package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.bookFor;
import static com.example.studiobooking.privacy.RetentionWorld.at;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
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

/** The daily retention run (ADR-002) with the clock on each rule's boundary, in studio time. */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(properties = {"app.login.ip-limit=100000", "app.closure-log.dir=target/closure-log-retention"})
class RetentionDailyRunIT {

    private static final Path LOG = Path.of("target/closure-log-retention/closures.jsonl");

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
    DailyRun dailyRun;

    private PrivacyWorld world;
    private RetentionWorld retention;

    @BeforeEach
    void setUp() throws IOException {
        Files.deleteIfExists(LOG);
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        retention = new RetentionWorld(world, dailyRun, clock);
    }

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        retention.forgetRuns();
        clock.reset();
    }

    private void sql(String statement, Object... params) {
        tx.executeWithoutResult(status -> {
            var spec = jdbc.sql(statement);
            for (var param : params) {
                spec = spec.param(param);
            }
            spec.update();
        });
    }

    private static OffsetDateTime utc(String studioTime) {
        return OffsetDateTime.ofInstant(at(studioTime), ZoneOffset.UTC);
    }

    /** Ana booked and marked, Ben waiting, on the class of AC-38: Tue 12 Jan 2027 18:30. */
    private UUID pastClass() {
        var pots = world.aClass("Pinch pots", "2027-01-12T18:30", 1);
        tx.executeWithoutResult(status -> {
            var booking = classes.booking(pots, world.ana);
            classes.entry(pots, world.ben);
            jdbc.sql("update bookings set created_by = :ana, updated_by = :ana")
                    .param("ana", world.ana)
                    .update();
            jdbc.sql("update waitlist_entries set created_by = :ben, updated_by = :ben")
                    .param("ben", world.ben)
                    .update();
            jdbc.sql("insert into attendance_marks (id, booking_id, value, first_marked_at, first_marked_by)"
                            + " values (uuidv7(), :booking, 'ATTENDED', now(), :mira)")
                    .param("booking", booking)
                    .param("mira", world.mira)
                    .update();
        });
        // Signed in lately, so that no warning comes into it.
        retention.active(world.ana, "2029-01-01T10:00");
        retention.active(world.ben, "2029-01-01T10:00");
        return pots;
    }

    private String links() {
        return world.one("select (select count(*) from bookings where customer_id is not null)"
                + " || ' ' || (select count(*) from waitlist_entries where customer_id is not null)");
    }

    @Test
    @DisplayName("AC-38.1 AC-38.2 AC-38.3 the link stays until the first run after 24 months, then goes; counts stay")
    void should_anonymiseAfter24Months() {
        var pots = pastClass();

        retention.run("2029-01-11T03:00");
        assertThat(links()).isEqualTo("1 1");
        retention.run("2029-01-12T03:00");
        assertThat(links()).isEqualTo("1 1");
        // Earlier than the run, not at it (FR-86).
        retention.run("2029-01-12T18:30:00");
        assertThat(links()).isEqualTo("1 1");

        var report = retention.run("2029-01-13T03:00");

        assertThat(report.failures()).isEmpty();
        assertThat(report.count("anonymise")).isEqualTo(1);
        assertThat(links()).isEqualTo("0 0");
        assertThat(world.one("select confirmed_count || ' ' || waiting_count from classes where id = ?", pots))
                .isEqualTo("1 0");
        assertThat(world.one("select value from attendance_marks")).isEqualTo("ATTENDED");
        assertThat(world.one("select status from waitlist_entries")).isEqualTo("NOT_PROMOTED");
        assertThat(world.one(
                        "select (select count(*) from bookings where ? in (created_by, updated_by, cancelled_by))"
                                + " + (select count(*) from waitlist_entries where ? in (created_by, updated_by,"
                                + " ended_by))",
                        world.ana,
                        world.ben))
                .isEqualTo("0");
        assertThat(world.outbox()).isEmpty();
        assertThat(retention.run("2029-01-14T03:00").count("anonymise")).isZero();
    }

    @Test
    @DisplayName("FR-86 one second after the 24 months is enough, and the cancelled booking of a customer who caused a"
            + " promotion loses its id too")
    void should_anonymiseEveryCustomerOfTheClass() {
        var pots = pastClass();
        sql(
                "update bookings set status = 'CANCELLED_BY_CUSTOMER', cancelled_at = booked_at, cancelled_by = ?",
                world.ana);
        // As a promotion leaves it: Cara's booking records Ana, whose cancellation caused it.
        var cara = accounts.customer("cara.li@example.com", "Cara Li", true);
        retention.active(cara, "2029-01-01T10:00");
        tx.executeWithoutResult(status -> classes.booking(pots, cara));
        sql("update bookings set created_by = ?, updated_by = ? where customer_id = ?", world.ana, world.ana, cara);

        retention.run("2029-01-12T18:30:01");

        assertThat(world.one(
                        "select count(*) from bookings where customer_id is not null or ? in (created_by, updated_by,"
                                + " cancelled_by)",
                        world.ana))
                .isEqualTo("0");
    }

    @Test
    @DisplayName(
            "AC-39.1 AC-39.6 23 months after the last sign-in or booking, to the second: one warning, with the date")
    void should_warnAfter23Months() {
        // The class of the booking is in May 2027; the booking counts from when it was made.
        retention.active(world.ana, "2027-01-04T10:00");
        sql("update accounts set last_booking_at = ? where id = ?", utc("2027-02-01T03:00"), world.ana);
        retention.active(world.ben, "2028-06-01T10:00");

        assertThat(retention.run("2029-01-01T02:59:59").count("warn")).isZero();
        assertThat(retention.warning(world.ana)).isEqualTo("none");

        assertThat(retention.run("2029-01-01T03:00").count("warn")).isEqualTo(1);

        assertThat(retention.warning(world.ana)).isEqualTo("2029-01-31 03:00:00");
        assertThat(retention.warning(world.ben)).isEqualTo("none");
        assertThat(world.outbox()).containsExactly("DELETION_WARNING PENDING");
        assertThat(world.one("select recipient_email || ' ' || (payload ->> 'deletionDueAt') from email_outbox"))
                .isEqualTo(world.anaEmail + " 2029-01-31T08:00:00Z");

        assertThat(retention.run("2029-01-02T03:00").count("warn")).isZero();
        assertThat(world.outbox()).hasSize(1);
    }

    @Test
    @DisplayName("Time rule 3: 23 months from 31 March end on the last day of February; 30 days keep the local time"
            + " across the spring change")
    void should_countInCalendarTime() {
        retention.active(world.ana, "2027-04-30T12:00");
        retention.active(world.ben, "2028-06-01T10:00");

        assertThat(retention.run("2029-03-30T11:59:59").count("warn")).isZero();
        // Clocks go forward on 11 March 2029: 30 days after 30 March are not touched, those after 1 March are.
        assertThat(retention.run("2029-03-30T12:00").count("warn")).isEqualTo(1);
        assertThat(retention.warning(world.ana)).isEqualTo("2029-04-29 12:00:00");

        retention.active(world.ana, "2027-03-31T03:00");
        assertThat(retention.run("2029-02-28T02:59:59").count("warn")).isZero();
        assertThat(retention.run("2029-02-28T03:00").count("warn")).isEqualTo(1);
        // 30 days later, after the change: the same wall-clock time, 29 days and 23 hours on.
        assertThat(retention.warning(world.ana)).isEqualTo("2029-03-30 03:00:00");
    }

    @Test
    @DisplayName("AC-39.2 the account is closed on the date, not before, with the account-closed email and the reason"
            + " in the record and the closure log, also when the two runs start a fraction apart")
    void should_closeOnTheDate() throws IOException {
        retention.active(world.ana, "2027-02-01T02:00");
        retention.active(world.ben, "2028-06-01T10:00");
        retention.run("2029-01-01T03:00:00.900");

        assertThat(retention.run("2029-01-30T03:00").count("close")).isZero();
        assertThat(retention.run("2029-01-31T02:59:59").count("close")).isZero();
        assertThat(retention.exists(world.ana)).isTrue();

        var report = retention.run("2029-01-31T03:00:00.100");

        assertThat(report.failures()).isEmpty();
        assertThat(report.count("close")).isEqualTo(1);
        assertThat(retention.exists(world.ana)).isFalse();
        assertThat(retention.exists(world.ben)).isTrue();
        assertThat(world.outbox()).containsExactly("DELETION_WARNING SKIPPED", "ACCOUNT_CLOSED PENDING");
        assertThat(world.one("select reason from account_closures")).isEqualTo("INACTIVITY");
        assertThat(Files.readString(LOG)).contains(world.ana.toString(), "\"reason\":\"INACTIVITY\"");
    }

    @Test
    @DisplayName("AC-39.3 FR-96 a sign-in after the warning clears it, unsent email included, and the account stays")
    void should_keepWhoSignsIn() {
        retention.active(world.ben, "2028-06-01T10:00");
        retention.active(world.ana, "2027-02-01T02:00");
        retention.run("2029-01-01T03:00");

        clock.set(at("2029-01-05T12:00"));
        world.signIn(world.anaEmail);

        assertThat(retention.warning(world.ana)).isEqualTo("none");
        assertThat(world.outbox()).containsExactly("DELETION_WARNING SKIPPED");
        assertThat(retention.run("2029-01-31T03:00").count("close")).isZero();
        assertThat(world.one("select status from accounts where id = ?", world.ana))
                .isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("AC-39.5 a booking by staff after the warning clears it and stays Confirmed")
    void should_keepWhoIsBooked() {
        retention.active(world.ben, "2028-06-01T10:00");
        retention.active(world.ana, "2027-02-01T02:00");
        retention.run("2029-01-01T03:00");
        var pots = world.aClass("Pinch pots", "2029-02-03T10:00", 2);
        clock.set(at("2029-01-15T12:00"));

        assertThat(bookFor(world.signIn(world.miraEmail), pots, world.ana).status())
                .isEqualTo(201);

        assertThat(retention.warning(world.ana)).isEqualTo("none");
        assertThat(world.outbox()).containsExactly("DELETION_WARNING SKIPPED", "BOOKING_CONFIRMED PENDING");
        assertThat(retention.run("2029-01-31T03:00").count("close")).isZero();
        assertThat(world.one("select status from bookings")).isEqualTo("CONFIRMED");
    }

    @Test
    @DisplayName("FR-96 backstop: a warning older than the latest activity is cleared, not acted on")
    void should_clearStaleWarnings() {
        retention.active(world.ana, "2029-01-05T10:00");
        retention.warned(world.ana, "2029-01-01T03:00", "2029-01-31T03:00");

        var report = retention.run("2029-01-31T03:00");

        assertThat(report.count("clear-warnings")).isEqualTo(1);
        assertThat(report.count("close")).isZero();
        assertThat(retention.warning(world.ana)).isEqualTo("none");
    }

    @Test
    @DisplayName("A warning alone deletes nobody: without 23 months of inactivity behind it the account stays")
    void should_notTrustAWarningAlone() {
        retention.active(world.ana, "2028-06-01T10:00");
        retention.warned(world.ana, "2029-01-01T03:00", "2029-01-31T03:00");

        assertThat(retention.run("2029-01-31T03:00").count("close")).isZero();
        assertThat(retention.exists(world.ana)).isTrue();
    }

    @Test
    @DisplayName("AC-39.4 an unfinished sign-up goes 7 days after the latest sign-up, to the second")
    void should_deleteUnconfirmed() {
        var eve = accounts.customer("eve.novak@example.com", "Eve Novak", false);
        sql("update accounts set adult_confirmed_at = ? where id = ?", utc("2027-01-04T03:00"), eve);
        sql("insert into email_outbox (id, template, recipient_email, payload, next_attempt_at)"
                + " values (uuidv7(), 'CONFIRM_EMAIL', 'eve.novak@example.com', '{}', now())");

        assertThat(retention.run("2027-01-11T02:59:59").count("unconfirmed")).isZero();
        // Signed up again on day 6: the 7 days start again.
        sql("update accounts set adult_confirmed_at = ? where id = ?", utc("2027-01-10T03:00"), eve);
        assertThat(retention.run("2027-01-11T03:00").count("unconfirmed")).isZero();
        assertThat(retention.run("2027-01-17T02:59:59").count("unconfirmed")).isZero();

        assertThat(retention.run("2027-01-17T03:00").count("unconfirmed")).isEqualTo(1);

        assertThat(retention.exists(eve)).isFalse();
        assertThat(world.outbox()).isEmpty();
        assertThat(world.one("select count(*) from account_closures")).isEqualTo("0");
    }

    @Test
    @DisplayName("Time rule 3: the 7 days end at the same studio time across the spring change (167 hours)")
    void should_keepLocalTimeAcrossSpringForward() {
        var eve = accounts.customer("eve.novak@example.com", "Eve Novak", false);
        sql("update accounts set adult_confirmed_at = ? where id = ?", utc("2027-03-10T03:00"), eve);

        assertThat(retention.run("2027-03-17T02:59:59").count("unconfirmed")).isZero();
        assertThat(retention.run("2027-03-17T03:00").count("unconfirmed")).isEqualTo(1);
    }

    @Test
    @DisplayName("NFR-28 NFR-17 finished emails, expired tokens and closure records go after 30 days, not before")
    void should_purgeAfter30Days() throws IOException {
        var cutoff = utc("2027-03-01T03:00");
        for (var finished : new OffsetDateTime[] {cutoff.minusSeconds(1), cutoff}) {
            sql(
                    "insert into email_outbox (id, template, recipient_email, payload, status, next_attempt_at,"
                            + " finished_at) values (uuidv7(), 'BOOKING_CANCELLED', 'x@example.com', '{}', 'FAILED',"
                            + " now(), ?)",
                    finished);
        }
        sql("insert into email_outbox (id, template, recipient_email, payload, next_attempt_at, created_at)"
                + " values (uuidv7(), 'BOOKING_CANCELLED', 'x@example.com', '{}', now(), '2020-01-01')");
        for (var expires : new OffsetDateTime[] {cutoff.minusSeconds(1), cutoff}) {
            sql(
                    "insert into account_tokens (id, account_id, purpose, token_hash, expires_at, created_at)"
                            + " values (uuidv7(), ?, 'RESET_PASSWORD', sha256(uuidv7()::text::bytea), ?,"
                            + " '2020-01-01')",
                    world.ana,
                    expires);
        }
        var old = UUID.randomUUID();
        var fresh = UUID.randomUUID();
        for (var closure : Map.of(old, cutoff.minusSeconds(1), fresh, cutoff).entrySet()) {
            sql(
                    "insert into account_closures (id, account_id, closed_at, reason) values (uuidv7(), ?, ?,"
                            + " 'CUSTOMER')",
                    closure.getKey(),
                    closure.getValue());
        }

        var report = retention.run("2027-03-31T03:00");

        // 30 elapsed days before 31 March 03:00 EDT is 1 March 02:00 EST: nothing of 1 March goes yet.
        assertThat(report.failures()).isEmpty();
        assertThat(report.count("emails") + report.count("tokens")).isZero();

        report = retention.run("2027-03-31T04:00");

        assertThat(report.count("emails")).isEqualTo(1);
        assertThat(report.count("tokens")).isEqualTo(1);
        assertThat(report.count("closure-log")).isEqualTo(1);
        assertThat(world.strings("select status from email_outbox order by status"))
                .containsExactly("FAILED", "PENDING");
        assertThat(world.one("select count(*) from account_tokens")).isEqualTo("1");
        assertThat(world.strings("select account_id::text from account_closures"))
                .containsExactly(fresh.toString());
        assertThat(Files.readString(LOG)).contains(fresh.toString()).doesNotContain(old.toString());
    }

    @Test
    @DisplayName("NFR-09 the slot of 03:00 is served once: missed, it runs at the next chance; a timer a moment early"
            + " still serves it")
    void should_serveEachSlotOnce() {
        clock.set(at("2027-01-12T02:59:59"));
        assertThat(dailyRun.runIfDue().orElseThrow().slot()).isEqualTo(at("2027-01-11T03:00"));
        assertThat(dailyRun.runIfDue()).isEmpty();

        clock.set(at("2027-01-12T02:59:59.999"));
        assertThat(dailyRun.runIfDue().orElseThrow().slot()).isEqualTo(at("2027-01-12T03:00"));

        // The app was down at 03:00 on the 13th and comes up at 09:00.
        clock.set(at("2027-01-13T09:00"));
        var late = dailyRun.runIfDue().orElseThrow();
        assertThat(late.slot()).isEqualTo(at("2027-01-13T03:00"));
        assertThat(late.runAt()).isEqualTo(at("2027-01-13T09:00"));
        assertThat(dailyRun.runIfDue()).isEmpty();
    }

    @Test
    @DisplayName("Days of the two clock changes have one run each, at 03:00 studio time")
    void should_haveOneSlotOnDaysOfClockChanges() {
        clock.set(at("2027-03-14T03:00"));
        assertThat(dailyRun.runIfDue().orElseThrow().slot()).isEqualTo(java.time.Instant.parse("2027-03-14T07:00:00Z"));
        assertThat(dailyRun.runIfDue()).isEmpty();
        clock.set(at("2027-11-07T03:00"));
        assertThat(dailyRun.runIfDue().orElseThrow().slot()).isEqualTo(java.time.Instant.parse("2027-11-07T08:00:00Z"));
        assertThat(dailyRun.runIfDue()).isEmpty();
    }

    @Test
    @DisplayName("A second instance holding the job row: nothing is done")
    void should_leaveARunThatIsUnderWay() throws Exception {
        retention.active(world.ben, "2028-06-01T10:00");
        retention.active(world.ana, "2027-02-01T02:00");
        clock.set(at("2029-01-01T03:00"));
        var held = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var other = Thread.ofVirtual()
                .start(() -> tx.executeWithoutResult(status -> {
                    jdbc.sql("select id from job_runs where job_name = 'daily-run' for update")
                            .query(UUID.class)
                            .single();
                    held.countDown();
                    try {
                        release.await();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                }));
        held.await();
        try {
            assertThat(dailyRun.runIfDue()).isEmpty();
            assertThat(world.outbox()).isEmpty();
        } finally {
            release.countDown();
            other.join();
        }
        assertThat(dailyRun.runIfDue().orElseThrow().count("warn")).isEqualTo(1);
    }

    @Test
    @DisplayName("One account that can't be locked doesn't stop the others or the other steps; the failure is recorded,"
            + " the slot stays open and the next run does what was left")
    void should_goOnAfterAFailure(CapturedOutput output) throws Exception {
        retention.active(world.ana, "2027-02-01T02:00");
        retention.active(world.ben, "2027-02-01T02:00");
        var eve = accounts.customer("eve.novak@example.com", "Eve Novak", false);
        sql("update accounts set adult_confirmed_at = ? where id = ?", utc("2027-01-04T03:00"), eve);
        clock.set(at("2029-01-01T03:00"));
        var held = new java.util.concurrent.CountDownLatch(1);
        var release = new java.util.concurrent.CountDownLatch(1);
        var other = Thread.ofVirtual()
                .start(() -> tx.executeWithoutResult(status -> {
                    jdbc.sql("select id from accounts where id = :id for update")
                            .param("id", world.ana)
                            .query(UUID.class)
                            .single();
                    held.countDown();
                    try {
                        release.await();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                }));
        held.await();
        DailyRun.Report report;
        try {
            report = dailyRun.runIfDue().orElseThrow();
        } finally {
            release.countDown();
            other.join();
        }

        assertThat(report.failures()).hasSize(1).first().asString().startsWith("warn:");
        assertThat(report.count("warn")).isEqualTo(1);
        assertThat(report.count("unconfirmed")).isEqualTo(1);
        assertThat(world.one("select (last_failed_at is not null)::text || ' ' || (last_succeeded_due_at is null)::text"
                        + " || ' ' || last_error from job_runs where job_name = 'daily-run'"))
                .startsWith("true true warn:");
        assertThat(output)
                .contains("daily-run unit failed step=warn id=" + world.ana)
                .contains("daily-run done")
                .doesNotContain(world.anaEmail, world.benEmail, "eve.novak@example.com", "Ana Ruiz");

        var again = dailyRun.runIfDue().orElseThrow();

        assertThat(again.failures()).isEmpty();
        assertThat(again.count("warn")).isEqualTo(1);
        assertThat(world.one("select coalesce(last_error, 'none') from job_runs where job_name = 'daily-run'"))
                .isEqualTo("none");
    }

    @Test
    @DisplayName("Closing for inactivity cancels a booking far ahead and serves the waitlist, as closing does")
    void should_closeAsTheCustomerWould() {
        var pots = world.aClass("Pinch pots", "2029-03-03T10:00", 1);
        ApiSession ana = world.signIn(world.anaEmail);
        ApiSession ben = world.signIn(world.benEmail);
        book(ana, pots);
        ben.post("/api/v1/me/waitlist-entries", Map.of("classId", pots.toString()));
        retention.active(world.ana, "2027-02-01T02:00");
        retention.warned(world.ana, "2029-01-01T03:00", "2029-01-31T03:00");
        sql("delete from email_outbox");

        retention.run("2029-01-31T03:00");

        assertThat(world.one("select status from bookings where customer_id = ?", world.ben))
                .isEqualTo("CONFIRMED");
        assertThat(world.outbox()).containsExactlyInAnyOrder("SEAT_PROMOTED PENDING", "ACCOUNT_CLOSED PENDING");
    }
}
