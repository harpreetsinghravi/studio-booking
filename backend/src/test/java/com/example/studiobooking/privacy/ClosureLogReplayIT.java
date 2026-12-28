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
import org.springframework.beans.factory.annotation.Autowired;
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
    @DisplayName("ADR-006 replay without the log directory refuses to start")
    void should_refuseWithoutTheDirectory() throws IOException {
        Files.delete(DIRECTORY);

        assertThatThrownBy(startup::replay)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("closure log directory");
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
                .containsExactly("{\"accountId\":\"" + id + "\",\"closedAt\":\"2027-01-04T15:00:00Z\"}");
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
