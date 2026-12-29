package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.bookFor;
import static com.example.studiobooking.privacy.PrivacyWorld.join;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.SqlStatements;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.Map;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class MyDataExportIT {

    private static final String EXPORT = "/api/v1/me/data-export";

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
    EntityManagerFactory entityManagers;

    private PrivacyWorld world;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() {
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
    }

    @Test
    @DisplayName("AC-36.1 three bookings, one entry and one mark, staff-made ones included; no staff name or id and"
            + " nobody else's data; not cached; no personal data in the file name")
    void should_exportEverythingOfHersAndNothingElse() {
        var past = world.aClass("Raku", "2027-01-02T10:00", 4);
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 4);
        var throwing = world.aClass("Throwing", "2027-01-17T10:00", 4);
        var glazing = world.aClass("Glazing", "2027-01-20T10:00", 1);
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        var mira = world.signIn(world.miraEmail);
        var attended = tx.execute(status -> classes.booking(past, world.ana));
        assertThat(mira.exchange(
                                "PUT",
                                "/api/v1/staff/bookings/" + attended + "/attendance",
                                Map.of("value", "ATTENDED"))
                        .status())
                .isEqualTo(200);
        book(ana, pots);
        assertThat(bookFor(mira, throwing, world.ana).status()).isEqualTo(201);
        book(ben, glazing);
        var entry = join(ana, glazing);
        book(ben, pots);
        tx.executeWithoutResult(status -> jdbc.sql(
                        "update accounts set phone = '555-0142', created_at = :at, adult_confirmed_at = :at where id = :id")
                .param("at", java.time.OffsetDateTime.parse("2026-12-01T14:30:00Z"))
                .param("id", world.ana)
                .update());

        var answer = ana.get(EXPORT);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.headers().getFirst("Content-Disposition"))
                .isEqualTo("attachment; filename=\"studio-booking-my-data-2027-01-04.json\"");
        assertThat(answer.headers().getFirst("Cache-Control")).contains("no-store");
        assertThat(answer.headers().getContentType().toString()).startsWith("application/json");
        var file = answer.json();
        assertThat(file.propertyNames())
                .containsExactlyInAnyOrder("exportedAt", "account", "bookings", "waitlistEntries", "attendanceMarks");
        var account = file.get("account");
        assertThat(account.propertyNames())
                .containsExactlyInAnyOrder(
                        "id",
                        "name",
                        "email",
                        "phone",
                        "status",
                        "signedUpAt",
                        "adultConfirmedAt",
                        "emailConfirmedAt",
                        "lastSignInAt",
                        "deletionDueAt");
        assertThat(account.get("name").asString()).isEqualTo("Ana Ruiz");
        assertThat(account.get("email").asString()).isEqualTo(world.anaEmail);
        assertThat(account.get("phone").asString()).isEqualTo("555-0142");
        assertThat(account.get("signedUpAt").asString()).isEqualTo("2026-12-01T14:30:00Z");
        assertThat(account.get("adultConfirmedAt").asString()).isEqualTo("2026-12-01T14:30:00Z");
        assertThat(account.get("lastSignInAt").asString()).isEqualTo("2027-01-04T15:00:00Z");
        assertThat(file.get("bookings")).hasSize(3);
        assertThat(file.get("bookings").valueStream().map(b -> b.get("source").asString()))
                .contains("STAFF", "SELF");
        assertThat(file.get("bookings")
                        .valueStream()
                        .filter(b -> !b.get("attendance").isNull()))
                .hasSize(1);
        assertThat(file.get("waitlistEntries")).hasSize(1);
        assertThat(file.get("waitlistEntries").get(0).get("id").asString()).isEqualTo(entry);
        assertThat(file.get("waitlistEntries").get(0).get("position").asInt()).isEqualTo(1);
        var mark = file.get("attendanceMarks").get(0);
        assertThat(mark.get("bookingId").asString()).isEqualTo(attended.toString());
        assertThat(mark.get("classTitle").asString()).isEqualTo("Raku");
        assertThat(mark.get("value").asString()).isEqualTo("ATTENDED");
        assertThat(answer.body())
                .doesNotContain("Mira", "Chen", world.miraEmail, world.mira.toString())
                .doesNotContain("Ben", world.benEmail, world.ben.toString())
                .doesNotContain("password", "bcrypt", "sessionEpoch");
    }

    @Test
    @DisplayName("AC-36.2 no bookings: her details and empty lists")
    void should_exportAnEmptyHistory() {
        var file = world.signIn(world.anaEmail).get(EXPORT).json();

        assertThat(file.get("account").get("email").asString()).isEqualTo(world.anaEmail);
        assertThat(file.get("bookings")).isEmpty();
        assertThat(file.get("waitlistEntries")).isEmpty();
        assertThat(file.get("attendanceMarks")).isEmpty();
    }

    @Test
    @DisplayName("AC-36.3 Ben gets his own file and no way to ask for Ana's; staff and visitors are refused")
    void should_onlyEverExportTheSessionsAccount() {
        var ana = world.signIn(world.anaEmail);
        book(ana, world.aClass("Pinch pots", "2027-01-16T10:00", 4));
        var ben = world.signIn(world.benEmail);

        var own = ben.get(EXPORT + "?accountId=" + world.ana);

        assertThat(own.status()).isEqualTo(200);
        assertThat(own.json().get("account").get("id").asString()).isEqualTo(world.ben.toString());
        assertThat(own.json().get("bookings")).isEmpty();
        assertThat(ben.get(EXPORT + "/" + world.ana).status()).isEqualTo(404);
        assertThat(world.signIn(world.miraEmail).get(EXPORT).status()).isEqualTo(403);
        assertThat(new com.example.studiobooking.support.ApiSession(client)
                        .get(EXPORT)
                        .status())
                .isEqualTo(401);
    }

    /**
     * Every column of every table, as the data model has them: where the download shows it, or why it doesn't. A new
     * column or table fails the test below until somebody decides which (FR-82).
     */
    private static final Map<String, Map<String, String>> IN_THE_FILE = Map.of(
            "accounts",
            columns(
                    "id account.id",
                    "name account.name",
                    "email account.email",
                    "phone account.phone",
                    "status account.status",
                    "created_at account.signedUpAt",
                    "adult_confirmed_at account.adultConfirmedAt",
                    "email_confirmed_at account.emailConfirmedAt",
                    "last_sign_in_at account.lastSignInAt",
                    "deletion_due_at account.deletionDueAt"),
            "bookings",
            columns(
                    "id bookings.id",
                    "class_id bookings.classInfo",
                    "customer_id account.id",
                    "status bookings.status",
                    "source bookings.source",
                    "booked_at bookings.bookedAt",
                    "cancel_by bookings.cancelBy",
                    "cancelled_at bookings.cancelledAt",
                    "promoted_from_entry_id waitlistEntries.promotedBookingId"),
            "waitlist_entries",
            columns(
                    "id waitlistEntries.id",
                    "class_id waitlistEntries.classInfo",
                    "customer_id account.id",
                    "status waitlistEntries.status",
                    "joined_at waitlistEntries.joinedAt",
                    "ended_at waitlistEntries.endedAt"),
            "attendance_marks",
            columns("booking_id attendanceMarks.bookingId", "value attendanceMarks.value"));

    private static final String RECORD_KEEPING = "record keeping: when the row was written and by whom (maybe staff)";
    private static final String NOT_LISTED = "the contract's download has no such part";

    private static final Map<String, Map<String, String>> LEFT_OUT = Map.ofEntries(
            Map.entry(
                    "accounts",
                    Map.ofEntries(
                            Map.entry("role", "always CUSTOMER"),
                            Map.entry("password_hash", "secret"),
                            Map.entry("session_epoch", "internal counter"),
                            Map.entry("deactivated_at", "staff only"),
                            Map.entry("last_booking_at", "not in the approved contract; the bookings show it"),
                            Map.entry(
                                    "inactivity_warned_at",
                                    "not in the approved contract; 30 days before deletionDueAt"),
                            Map.entry("updated_at", RECORD_KEEPING),
                            Map.entry("created_by", RECORD_KEEPING),
                            Map.entry("updated_by", RECORD_KEEPING),
                            Map.entry("version", RECORD_KEEPING))),
            Map.entry(
                    "bookings",
                    all("cancelled_by created_at updated_at created_by updated_by version", RECORD_KEEPING)),
            Map.entry(
                    "waitlist_entries",
                    Map.ofEntries(
                            Map.entry("source", "not in the approved contract"),
                            Map.entry("queue_no", "shown as the position"),
                            Map.entry("ended_by", RECORD_KEEPING),
                            Map.entry("created_at", RECORD_KEEPING),
                            Map.entry("updated_at", RECORD_KEEPING),
                            Map.entry("created_by", RECORD_KEEPING),
                            Map.entry("updated_by", RECORD_KEEPING),
                            Map.entry("version", RECORD_KEEPING))),
            Map.entry(
                    "attendance_marks",
                    all(
                            "id first_marked_at first_marked_by created_at updated_at created_by updated_by version",
                            RECORD_KEEPING)),
            Map.entry(
                    "account_tokens",
                    all(
                            "id account_id purpose token_hash new_email expires_at consumed_at superseded_at created_at"
                                    + " updated_at created_by updated_by version",
                            NOT_LISTED + " (single-use links; a pending new_email is shown on the profile, OI-Q9)")),
            Map.entry(
                    "email_outbox",
                    all(
                            "id template recipient_email payload status attempts next_attempt_at claimed_until"
                                    + " last_error sent_at finished_at created_at updated_at created_by updated_by"
                                    + " version",
                            NOT_LISTED + " (emails, kept 30 days)")),
            Map.entry(
                    "account_closures",
                    all(
                            "id account_id closed_at reason exported_at created_at updated_at created_by updated_by"
                                    + " version",
                            "only closed accounts are in it, and they can't download")),
            Map.entry(
                    "classes",
                    all(
                            "id title description start_at duration_minutes teacher_id capacity price_usd status"
                                    + " cancelled_at cancelled_by confirmed_count waiting_count has_history"
                                    + " waitlist_closed_at identity_retained_until identity_removed_at created_at"
                                    + " updated_at created_by updated_by version",
                            "the studio's data, not the customer's; classInfo gives what a booking is for")),
            Map.entry(
                    "job_runs",
                    all(
                            "id job_name last_started_at last_succeeded_at last_succeeded_due_at last_failed_at"
                                    + " last_error created_at updated_at created_by updated_by version",
                            "no customer data")),
            Map.entry(
                    "flyway_schema_history",
                    all(
                            "installed_rank version description type script checksum installed_by installed_on"
                                    + " execution_time success",
                            "no customer data")));

    private static Map<String, String> columns(String... columnAndPath) {
        return Stream.of(columnAndPath)
                .map(pair -> pair.split(" "))
                .collect(Collectors.toMap(pair -> pair[0], pair -> pair[1]));
    }

    private static Map<String, String> all(String columns, String why) {
        return Stream.of(columns.split(" ")).collect(Collectors.toMap(column -> column, column -> why));
    }

    @Test
    @DisplayName("FR-82 every column of the database is in the download or left out for a stated reason, and every"
            + " place named for it is really in the file")
    void should_accountForEveryColumn() {
        var decided = new TreeSet<String>();
        Stream.of(IN_THE_FILE, LEFT_OUT)
                .forEach(map -> map.forEach((table, columns) -> columns.keySet()
                        .forEach(column -> assertThat(decided.add(table + "." + column))
                                .as("decided twice: %s.%s", table, column)
                                .isTrue())));
        var stored = tx.execute(status -> jdbc.sql("""
                        select table_name || '.' || column_name from information_schema.columns
                        where table_schema = 'public'""").query(String.class).list());
        assertThat(decided).containsExactlyInAnyOrderElementsOf(stored);

        // A file with something in every list.
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 1);
        var past = world.aClass("Raku", "2027-01-02T10:00", 4);
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        var blocking = book(ben, pots);
        join(ana, pots);
        assertThat(ben.post("/api/v1/me/bookings/" + blocking + "/cancel", null).status())
                .isEqualTo(200);
        var attended = tx.execute(status -> classes.booking(past, world.ana));
        assertThat(world.signIn(world.miraEmail)
                        .exchange(
                                "PUT",
                                "/api/v1/staff/bookings/" + attended + "/attendance",
                                Map.of("value", "ATTENDED"))
                        .status())
                .isEqualTo(200);
        var file = ana.get(EXPORT).json();

        IN_THE_FILE.values().stream()
                .flatMap(columns -> columns.values().stream())
                .forEach(path -> {
                    var at = path.split("\\.");
                    var part = file.get(at[0]);
                    var item = part.isArray() ? part.get(0) : part;
                    assertThat(item.propertyNames()).as(path).contains(at[1]);
                });
    }

    @Test
    @DisplayName("NFR-01 the same statements for one record as for nine")
    void should_notGrowWithTheHistory() {
        var ana = world.signIn(world.anaEmail);
        book(ana, world.aClass("Class 0", "2027-01-16T10:00", 4));
        var few = SqlStatements.count(
                entityManagers, () -> assertThat(ana.get(EXPORT).status()).isEqualTo(200));
        for (int i = 1; i < 9; i++) {
            book(ana, world.aClass("Class " + i, "2027-01-17T1" + i + ":00", 4));
        }

        var many = SqlStatements.count(
                entityManagers, () -> assertThat(ana.get(EXPORT).status()).isEqualTo(200));

        assertThat(many).isEqualTo(few);
    }
}
