package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.RetentionWorld.at;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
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

/**
 * The limits of the daily run. Warnings and closures carry over what is above theirs, so that no cohort stays for good;
 * anonymising and deleting sign-ups do nothing above theirs. Either way every run says so.
 */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(
        properties = {
            "app.retention.max-classes=1",
            "app.retention.max-closures=12",
            "app.retention.max-warnings=3",
            "app.retention.max-unconfirmed=1",
            "app.closure-log.dir=target/closure-log-limits"
        })
class RetentionLimitsIT {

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
    void setUp() {
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        retention = new RetentionWorld(world, dailyRun, clock);
        // Ana and Ben stay out of the way: in use until long after.
        retention.active(world.ana, "2028-12-01T10:00");
        retention.active(world.ben, "2028-12-01T10:00");
    }

    @AfterEach
    void restoreClock() {
        retention.forgetRuns();
        clock.reset();
    }

    private List<UUID> cohort(int size, String lastActive) {
        var ids = new ArrayList<UUID>();
        for (var i = 0; i < size; i++) {
            var id = accounts.customer("c" + ids.size() + "-" + UUID.randomUUID() + "@example.com", "Cara Li", true);
            retention.active(id, lastActive);
            ids.add(id);
        }
        return ids;
    }

    /** The run of this day's 03:00, with the job's memory as the days before left it. */
    private java.util.Optional<DailyRun.Report> daily(LocalDate day) {
        clock.set(at(day + "T03:00"));
        return dailyRun.runIfDue();
    }

    private String job() {
        return world.one("select coalesce(last_error, 'none') || ' served='"
                + " || coalesce(to_char(last_succeeded_due_at at time zone 'America/New_York', 'YYYY-MM-DD'), 'none')"
                + " from job_runs where job_name = 'daily-run'");
    }

    private long left() {
        return Long.parseLong(world.one("select count(*) from accounts where name = 'Cara Li'"));
    }

    @Test
    @DisplayName("A cohort at the warning limit is warned in one run and closed, all of it, 30 days later")
    void should_closeACohortAtTheLimit() {
        cohort(3, "2027-02-01T02:00");

        assertThat(daily(LocalDate.parse("2029-01-01")).orElseThrow().count("warn"))
                .isEqualTo(3);
        var closing = daily(LocalDate.parse("2029-01-31")).orElseThrow();

        assertThat(closing.count("close")).isEqualTo(3);
        assertThat(closing.failures()).isEmpty();
        assertThat(left()).isZero();
    }

    @Test
    @DisplayName("A launch of 8 against a limit of 3: warned over three days, said each time, once a day, then closed")
    void should_shrinkABacklogOfWarningsEveryDay(CapturedOutput output) {
        cohort(8, "2027-02-01T02:00");
        var day = LocalDate.parse("2029-01-01");

        var first = daily(day).orElseThrow();
        assertThat(first.count("warn")).isEqualTo(3);
        assertThat(first.failures()).containsExactly("warn:Backlog");
        assertThat(job()).isEqualTo("warn:Backlog served=2029-01-01");
        assertThat(output).contains("daily-run step over limit step=warn eligible=8 limit=3 done=3 left=5");
        // A restart the same day does not take another three.
        assertThat(daily(day)).isEmpty();

        assertThat(daily(day.plusDays(1)).orElseThrow().count("warn")).isEqualTo(3);
        var last = daily(day.plusDays(2)).orElseThrow();
        assertThat(last.count("warn")).isEqualTo(2);
        assertThat(last.failures()).isEmpty();
        assertThat(job()).isEqualTo("none served=2029-01-03");

        for (var later = 0; later < 3; later++) {
            daily(day.plusDays(30 + later));
        }
        assertThat(left()).isZero();
    }

    @Test
    @DisplayName("A record that fails beside a backlog: both are said, and the day's limit is not taken twice")
    void should_takeOneLimitADayAlsoBesideAFailure() {
        var ids = cohort(8, "2027-02-01T02:00");
        ids.sort(java.util.Comparator.comparing(UUID::toString));
        sql("create function refuse_one() returns trigger language plpgsql as"
                + " $$ begin raise exception 'refused'; end $$");
        sql("create trigger refuse_one before update on accounts for each row when (old.id = '" + ids.getFirst()
                + "') execute function refuse_one()");
        try {
            var day = LocalDate.parse("2029-01-01");

            var first = daily(day).orElseThrow();

            assertThat(first.count("warn")).isEqualTo(3);
            assertThat(first.failures()).hasSize(2).last().isEqualTo("warn:Backlog");
            assertThat(job()).startsWith("warn:").contains(",warn:Backlog").endsWith("served=2029-01-01");
            assertThat(daily(day)).isEmpty();
        } finally {
            sql("drop trigger refuse_one on accounts");
            sql("drop function refuse_one()");
        }
    }

    private void sql(String statement) {
        tx.executeWithoutResult(status -> jdbc.sql(statement).update());
    }

    @Test
    @DisplayName("More due than the closure limit (days missed, an import): the longest due first, none for good")
    void should_shrinkABacklogOfClosuresEveryDay(CapturedOutput output) {
        var due = cohort(30, "2027-02-01T02:00");
        due.forEach(id -> retention.warned(id, "2029-01-01T03:00", "2029-01-31T03:00"));
        var oldest = due.getLast();
        retention.warned(oldest, "2028-12-01T03:00", "2028-12-31T03:00");
        var day = LocalDate.parse("2029-02-10");

        var first = daily(day).orElseThrow();

        assertThat(first.count("close")).isEqualTo(12);
        assertThat(first.failures()).containsExactly("close:Backlog");
        assertThat(retention.exists(oldest)).isFalse();
        assertThat(left()).isEqualTo(18);
        assertThat(output).contains("daily-run step over limit step=close eligible=30 limit=12 done=12 left=18");
        assertThat(daily(day.plusDays(1)).orElseThrow().count("close")).isEqualTo(12);
        var last = daily(day.plusDays(2)).orElseThrow();
        assertThat(last.count("close")).isEqualTo(6);
        assertThat(last.failures()).isEmpty();
        assertThat(left()).isZero();
    }

    @Test
    @DisplayName("Classes and sign-ups above their limit: nothing done, said, the slot unserved, the closure log kept")
    void should_holdWhatHadNoWarning(CapturedOutput output) {
        world.aClass("Pinch pots", "2027-01-12T18:30", 4);
        world.aClass("Glazing", "2027-01-13T18:30", 4);
        for (var name : new String[] {"eve", "uma"}) {
            var id = accounts.customer(name + "@example.com", "Eve Novak", false);
            tx.executeWithoutResult(status -> jdbc.sql("update accounts set adult_confirmed_at = :at where id = :id")
                    .param("at", OffsetDateTime.ofInstant(at("2027-01-04T10:00"), ZoneOffset.UTC))
                    .param("id", id)
                    .update());
        }
        tx.executeWithoutResult(status -> jdbc.sql(
                        "insert into account_closures (id, account_id, closed_at, reason, exported_at, created_at,"
                                + " updated_at) values (uuidv7(), uuidv7(), '2027-01-01T00:00Z', 'CUSTOMER',"
                                + " '2027-01-01T00:00Z', now(), now())")
                .update());

        var report = daily(LocalDate.parse("2029-02-01")).orElseThrow();

        assertThat(report.failures()).containsExactly("anonymise:CeilingExceeded", "unconfirmed:CeilingExceeded");
        assertThat(world.one("select count(*) from classes where identity_removed_at is not null"))
                .isEqualTo("0");
        assertThat(world.one("select count(*) from accounts where name = 'Eve Novak'"))
                .isEqualTo("2");
        assertThat(world.one("select count(*) from account_closures")).isEqualTo("1");
        assertThat(job()).isEqualTo("anonymise:CeilingExceeded,unconfirmed:CeilingExceeded served=none");
        assertThat(output)
                .contains("daily-run step held step=anonymise eligible=2 limit=1", "APP_RETENTION_MAX_CLASSES")
                .contains("closure-log not pruned");
    }
}
