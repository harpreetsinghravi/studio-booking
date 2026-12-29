package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.RetentionWorld.at;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.regex.Pattern;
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

/** A clock that was ahead for one run leaves a served slot in the future: that must not stop the job in silence. */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(properties = "app.closure-log.dir=target/closure-log-clock")
class DailyRunClockFaultIT {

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

    @Autowired
    ClosureLog closureLog;

    @BeforeEach
    void setUp() throws IOException {
        Files.deleteIfExists(Path.of("target/closure-log-clock", ClosureLog.FILE));
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        retention = new RetentionWorld(world, dailyRun, clock);
        retention.active(world.ana, "2028-06-01T10:00");
        retention.active(world.ben, "2028-06-01T10:00");
    }

    @AfterEach
    void restoreClock() {
        retention.forgetRuns();
        clock.reset();
    }

    private void sql(String statement) {
        tx.executeWithoutResult(status -> jdbc.sql(statement).update());
    }

    private String job(String column) {
        return world.one("select coalesce(to_char(" + column + " at time zone 'America/New_York',"
                + " 'YYYY-MM-DD HH24:MI'), 'none') from job_runs where job_name = 'daily-run'");
    }

    private java.util.Optional<DailyRun.Report> at0900(String day) {
        clock.set(at(day + "T09:00"));
        return dailyRun.runIfDue();
    }

    @Test
    @DisplayName("After a run with the clock ahead: one loud run that removes and sends nothing, then all steps again")
    void should_holdOneRunAndRecover(CapturedOutput output) {
        assertThat(at0900("2030-01-01")).isPresent();
        var due = accounts.customer("cara.li@example.com", "Cara Li", true);
        retention.active(due, "2026-06-01T10:00");
        retention.warned(due, "2028-11-01T03:00", "2028-12-01T03:00");
        // Warned by the run of the wrong clock.
        var warnedAhead = accounts.customer("dan.weiss@example.com", "Dan Weiss", true);
        retention.active(warnedAhead, "2026-06-01T10:00");
        retention.warned(warnedAhead, "2030-01-01T09:00", "2030-01-31T09:00");
        var unused = accounts.customer("eve@example.com", "Eve Novak", true);
        retention.active(unused, "2026-06-01T10:00");
        var lapsed = accounts.customer("uma@example.com", "Uma Novak", false);
        sql("update accounts set adult_confirmed_at = '2028-06-01T00:00Z' where id = '" + lapsed + "'");
        sql("delete from email_outbox");
        sql("insert into email_outbox (id, template, recipient_email, payload, status, next_attempt_at, finished_at,"
                + " sent_at) values (uuidv7(), 'BOOKING_CONFIRMED', 'x@example.com', '{}', 'SENT', '2028-01-01T00:00Z',"
                + " '2028-01-01T00:00Z', '2028-01-01T00:00Z')");
        var old = UUID.randomUUID();
        closureLog.append(old, at("2028-01-01T10:00"), ClosureReason.CUSTOMER);

        var report = at0900("2029-01-02").orElseThrow();

        assertThat(report.failures()).containsExactly(DailyRun.SLOT_IN_THE_FUTURE);
        assertThat(report.done()).containsOnlyKeys("clear-warnings", "closure-log");
        assertThat(retention.exists(due)).isTrue();
        assertThat(retention.exists(lapsed)).isTrue();
        assertThat(retention.warning(unused)).isEqualTo("none");
        assertThat(retention.warning(warnedAhead)).isEqualTo("none");
        assertThat(world.outbox()).hasSize(1);
        assertThat(closureLog.read().closures())
                .extracting(ClosureRecords.Closure::accountId)
                .contains(old);
        assertThat(job("last_succeeded_due_at")).isEqualTo("2029-01-02 03:00");
        assertThat(job("last_succeeded_at")).isEqualTo("none");
        assertThat(job("last_failed_at")).isEqualTo("2029-01-02 09:00");
        assertThat(output).contains("daily-run clock fault storedSlot=", "This run removes, deletes and sends nothing");
        // A restart the same day does not run the rest.
        assertThat(dailyRun.runIfDue()).isEmpty();

        var next = at0900("2029-01-03").orElseThrow();

        assertThat(next.failures()).isEmpty();
        assertThat(retention.exists(due)).isFalse();
        assertThat(retention.exists(lapsed)).isFalse();
        assertThat(retention.warning(unused)).isNotEqualTo("none");
        assertThat(retention.warning(warnedAhead)).isNotEqualTo("none");
    }

    @Test
    @DisplayName("The job runs on every day after the clock was put right")
    void should_keepRunning() {
        assertThat(at0900("2030-01-01")).isPresent();
        var day = LocalDate.parse("2029-01-02");

        for (var later = 0; later < 10; later++) {
            assertThat(at0900(day.plusDays(later).toString())).isPresent();
        }
    }

    @Test
    @DisplayName("The runbook's health query calls a time in the future an incident, and a good run none")
    void should_seeFutureTimesInTheHealthCheck() throws IOException {
        var sql = Pattern.compile("```sql\\n(.*?);\\s*```", Pattern.DOTALL)
                .matcher(Files.readString(Path.of("../docs/ops/runbook.md")));
        assertThat(sql.find()).isTrue();
        var now = OffsetDateTime.now(ZoneOffset.UTC);

        assertThat(incident(sql.group(1), now.minusHours(1), now.minusHours(2), null))
                .isFalse();
        assertThat(incident(sql.group(1), now.plusDays(300), now.minusHours(2), null))
                .isTrue();
        assertThat(incident(sql.group(1), now.minusHours(1), now.plusDays(300), null))
                .isTrue();
        assertThat(incident(sql.group(1), now.minusHours(30), now.minusHours(31), null))
                .isTrue();
        assertThat(incident(sql.group(1), now.minusHours(2), now.minusHours(2), now.minusHours(1)))
                .isTrue();
        assertThat(incident(sql.group(1), null, now.minusHours(2), now.minusHours(1)))
                .isTrue();
    }

    private boolean incident(String query, OffsetDateTime succeeded, OffsetDateTime slot, OffsetDateTime failed) {
        return tx.execute(status -> {
            jdbc.sql("update job_runs set last_succeeded_at = :ok, last_succeeded_due_at = :slot,"
                            + " last_failed_at = :failed where job_name = 'daily-run'")
                    .param("ok", succeeded, java.sql.Types.TIMESTAMP_WITH_TIMEZONE)
                    .param("slot", slot, java.sql.Types.TIMESTAMP_WITH_TIMEZONE)
                    .param("failed", failed, java.sql.Types.TIMESTAMP_WITH_TIMEZONE)
                    .update();
            return (Boolean) jdbc.sql(query).query().singleRow().get("incident");
        });
    }
}
