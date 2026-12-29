package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.close;
import static com.example.studiobooking.privacy.PrivacyWorld.join;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.PersonalData;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * ADR-006 §5: restore the database as it was before a closure, keep the closure log, replay. The "dump" is a copy of
 * every table in a schema of its own, put back with triggers off, as {@code pg_restore} does.
 */
@HttpIntegrationTest
@TestPropertySource(properties = {"app.login.ip-limit=100000", "app.closure-log.dir=target/closure-log-replay"})
@ExtendWith(OutputCaptureExtension.class)
class ClosureLogReplayIT {

    private static final Path DIRECTORY = Path.of("target/closure-log-replay");
    private static final Path LOG = DIRECTORY.resolve("closures.jsonl");

    /** Parents first. */
    private static final List<String> TABLES = List.of(
            "accounts",
            "account_tokens",
            "classes",
            "waitlist_entries",
            "bookings",
            "attendance_marks",
            "email_outbox",
            "account_closures");

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    ClosureStartup startup;

    @Autowired
    ClosureExport export;

    @Autowired
    ClosureRecords records;

    private PrivacyWorld world;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() throws IOException {
        Files.createDirectories(DIRECTORY);
        Files.deleteIfExists(LOG);
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
    }

    @AfterEach
    void dropDump() {
        tx.executeWithoutResult(
                status -> jdbc.sql("drop schema if exists dump cascade").update());
    }

    private void dump() {
        tx.executeWithoutResult(status -> {
            jdbc.sql("create schema dump").update();
            TABLES.forEach(table -> jdbc.sql("create table dump." + table + " as select * from public." + table)
                    .update());
        });
    }

    private void restore() {
        tx.executeWithoutResult(status -> {
            jdbc.sql("set local session_replication_role = replica").update();
            jdbc.sql("truncate " + String.join(", ", TABLES)).update();
            TABLES.forEach(table -> jdbc.sql("insert into public." + table + " select * from dump." + table)
                    .update());
        });
    }

    @Test
    @DisplayName("NFR-17 after restoring an older dump, replay closes the account again: seats freed and waitlists"
            + " served, no email to the person, and a second replay changes nothing")
    void should_closeAgainAfterARestore() throws IOException {
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 1);
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        book(ana, pots);
        join(ben, pots);
        dump();
        assertThat(close(ana).status()).isEqualTo(204);
        var line = Files.readString(LOG);
        restore();
        var stored = new PersonalData(jdbc, tx);
        assertThat(stored.columnsHolding(world.anaEmail)).contains("accounts.email");
        clock.advance(Duration.ofHours(3));

        assertThat(startup.replay()).isEqualTo(1);

        assertThat(world.one("select count(*) from accounts where id = ?", world.ana))
                .isEqualTo("0");
        assertThat(stored.columnsHolding(world.anaEmail)).isEmpty();
        assertThat(stored.columnsHolding("Ana Ruiz")).isEmpty();
        assertThat(stored.columnsHolding(world.ana.toString())).containsExactly("account_closures.account_id");
        assertThat(world.one("select status from bookings where customer_id = ?", world.ben))
                .isEqualTo("CONFIRMED");
        // Her waiting confirmation is skipped; no account-closed email; Ben hears of his seat.
        assertThat(world.outbox()).containsExactlyInAnyOrder("BOOKING_CONFIRMED SKIPPED", "SEAT_PROMOTED PENDING");
        // Recorded with the time of the closure itself, and the log not written twice.
        assertThat(line).contains("\"closedAt\":\"2027-01-04T15:00:00Z\"");
        assertThat(world.one("select to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' '"
                        + " || (exported_at is not null) from account_closures"))
                .isEqualTo("2027-01-04 15:00 true");
        assertThat(Files.readString(LOG)).isEqualTo(line);
        assertThat(startup.replay()).isZero();
    }

    @Test
    @DisplayName("ADR-006 a class that has started since the closure is cancelled all the same, as it was then")
    void should_judgeByTheTimeOfTheClosure() {
        var pots = world.aClass("Pinch pots", "2027-01-04T12:00", 2);
        var ana = world.signIn(world.anaEmail);
        book(ana, pots);
        dump();
        assertThat(close(ana).status()).isEqualTo(204);
        restore();
        clock.advance(Duration.ofHours(5));

        assertThat(startup.replay()).isEqualTo(1);

        assertThat(world.one("select status from bookings")).isEqualTo("CANCELLED_BY_CUSTOMER");
    }

    @Test
    @DisplayName("NFR-17 replay with the directory there but no file (a new or lost volume) refuses, and leaves it so")
    void should_refuseWithoutTheFile() {
        assertThat(DIRECTORY).isDirectory();

        assertThatThrownBy(startup::replay)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("no closure log");

        assertThat(LOG).doesNotExist();
    }

    @Test
    @DisplayName("NFR-17 a damaged line: the closures that can be read are applied, the one after it too, and then the"
            + " start is refused")
    void should_applyTheReadableLinesAndRefuse() throws IOException {
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        dump();
        assertThat(close(ana).status()).isEqualTo(204);
        Files.writeString(LOG, "{\"accountId\":\"cut\n", java.nio.file.StandardOpenOption.APPEND);
        assertThat(close(ben).status()).isEqualTo(204);
        restore();

        assertThatThrownBy(startup::replay)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("1 line(s)");

        assertThat(world.one(
                        "select count(*) from accounts where id in (cast(? as uuid), cast(? as uuid))",
                        world.ana,
                        world.ben))
                .isEqualTo("0");
    }

    @Test
    @DisplayName("NFR-17 an empty log is served, and said loudly")
    void should_sayThatTheLogIsEmpty(CapturedOutput output) throws IOException {
        Files.createFile(LOG);

        assertThat(startup.replay()).isZero();

        assertThat(output).contains("logged=0 closed=0 unreadable=0").contains("the closure log is EMPTY");
    }

    @Test
    @DisplayName("NFR-17 replay sends nothing the restored outbox still holds for the closed account: it is skipped and"
            + " emptied, and other people's email waits on")
    void should_notSendWhatTheDumpHeldAsWaiting() {
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 2);
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        var cancelled = book(ana, pots);
        book(ben, pots);
        // A cancellation is still true at closing time: an ordinary closure would send it.
        assertThat(ana.post("/api/v1/me/bookings/" + cancelled + "/cancel", null)
                        .status())
                .isEqualTo(200);
        dump();
        assertThat(close(ana).status()).isEqualTo(204);
        restore();
        assertThat(world.outbox()).contains("BOOKING_CANCELLED PENDING");

        assertThat(startup.replay()).isEqualTo(1);

        assertThat(world.outbox())
                .containsExactlyInAnyOrder(
                        "BOOKING_CONFIRMED SKIPPED", "BOOKING_CANCELLED SKIPPED", "BOOKING_CONFIRMED PENDING");
        assertThat(new PersonalData(jdbc, tx).columnsHolding(world.anaEmail)).isEmpty();
        assertThat(new PersonalData(jdbc, tx).columnsHolding("Ana Ruiz")).isEmpty();
    }

    @Test
    @DisplayName("ADR-006 a normal start creates the file and says so once")
    void should_createTheFileAtStart(CapturedOutput output) {
        startup.stop();
        startup.start();

        assertThat(LOG).isEmptyFile();
        assertThat(output).contains("closure-log created, empty");
    }

    @Test
    @DisplayName("NFR-17 a log that lacks closures the database records is said at start (a wrong or lost volume)")
    void should_sayThatClosuresAreMissingFromTheLog(CapturedOutput output) {
        var id = java.util.UUID.randomUUID();
        tx.executeWithoutResult(status -> records.add(id, clock.instant(), ClosureReason.CUSTOMER, clock.instant()));

        startup.stop();
        startup.start();

        assertThat(output).contains("lacks closures the database records count=1");
    }

    @Test
    @DisplayName("ADR-006 a closure missing from the log is appended at the next start")
    void should_appendWhatWasMissed() throws IOException {
        var id = java.util.UUID.randomUUID();
        tx.executeWithoutResult(status -> records.add(id, clock.instant(), ClosureReason.CUSTOMER, null));
        startup.stop();

        startup.start();
        export.exportPending();

        assertThat(Files.readAllLines(LOG))
                .containsExactly(
                        "{\"accountId\":\"" + id + "\",\"closedAt\":\"2027-01-04T15:00:00Z\",\"reason\":\"CUSTOMER\"}");
        assertThat(world.one("select (exported_at is not null)::text from account_closures"))
                .isEqualTo("true");
    }

    @Test
    @DisplayName("ADR-006 a log that can't be written doesn't undo the closure; the record waits for the next try")
    void should_closeWhenTheLogFails() throws IOException {
        Files.delete(DIRECTORY);
        Files.writeString(DIRECTORY, "in the way");
        try {
            var ana = world.signIn(world.anaEmail);

            assertThat(close(ana).status()).isEqualTo(204);

            assertThat(world.one("select (exported_at is null)::text from account_closures"))
                    .isEqualTo("true");
        } finally {
            Files.delete(DIRECTORY);
        }
        export.exportPending();
        assertThat(Files.readAllLines(LOG)).hasSize(1);
    }
}
