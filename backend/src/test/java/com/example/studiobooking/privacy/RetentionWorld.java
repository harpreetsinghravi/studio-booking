package com.example.studiobooking.privacy;

import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestClasses;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

/**
 * The people of {@link PrivacyWorld} with their activity set to chosen studio times, and the daily run at chosen ones.
 * Ana and Ben start out active on Mon 4 Jan 2027.
 */
final class RetentionWorld {

    final PrivacyWorld world;
    private final DailyRun dailyRun;
    private final MutableClock clock;

    RetentionWorld(PrivacyWorld world, DailyRun dailyRun, MutableClock clock) {
        this.world = world;
        this.dailyRun = dailyRun;
        this.clock = clock;
        forgetRuns();
        active(world.ana, "2027-01-04T10:00");
        active(world.ben, "2027-01-04T10:00");
    }

    static Instant at(String studioTime) {
        return TestClasses.studioTime(studioTime).toInstant();
    }

    /** The job's memory is wiped, so that a run can be made at any time, also the same day twice. */
    void forgetRuns() {
        world.tx.executeWithoutResult(status -> world.jdbc
                .sql("update job_runs set last_started_at = null, last_succeeded_at = null,"
                        + " last_succeeded_due_at = null, last_failed_at = null, last_error = null"
                        + " where job_name = 'daily-run'")
                .update());
    }

    DailyRun.Report run(String studioTime) {
        forgetRuns();
        clock.set(at(studioTime));
        return dailyRun.runIfDue().orElseThrow();
    }

    /** Sign-up, confirmation and sign-in at this time; no booking, no warning. */
    void active(UUID account, String studioTime) {
        world.tx.executeWithoutResult(status -> world.jdbc
                .sql("update accounts set adult_confirmed_at = :at, email_confirmed_at = :at, last_sign_in_at = :at,"
                        + " last_booking_at = null, inactivity_warned_at = null, deletion_due_at = null"
                        + " where id = :id")
                .param("at", OffsetDateTime.ofInstant(at(studioTime), ZoneOffset.UTC))
                .param("id", account)
                .update());
    }

    /** As a warning of this time left the account. */
    void warned(UUID account, String warnedAt, String dueAt) {
        world.tx.executeWithoutResult(status -> world.jdbc
                .sql("update accounts set inactivity_warned_at = :warned, deletion_due_at = :due where id = :id")
                .param("warned", OffsetDateTime.ofInstant(at(warnedAt), ZoneOffset.UTC))
                .param("due", OffsetDateTime.ofInstant(at(dueAt), ZoneOffset.UTC))
                .param("id", account)
                .update());
    }

    String warning(UUID account) {
        return world.one(
                "select coalesce(to_char(deletion_due_at at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI:SS'),"
                        + " 'none') from accounts where id = ?",
                account);
    }

    boolean exists(UUID account) {
        return world.one("select count(*) from accounts where id = ?", account).equals("1");
    }
}
