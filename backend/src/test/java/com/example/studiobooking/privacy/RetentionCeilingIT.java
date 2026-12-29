package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.RetentionWorld.at;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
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

/** The guard against a wrong clock or the wrong database: above its limit a step does nothing and says so. */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(
        properties = {
            "app.retention.max-classes=1",
            "app.retention.max-closures=1",
            "app.retention.max-warnings=1",
            "app.retention.max-unconfirmed=1",
            "app.closure-log.dir=target/closure-log-ceiling"
        })
class RetentionCeilingIT {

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
    }

    @AfterEach
    void restoreClock() {
        retention.forgetRuns();
        clock.reset();
    }

    @Test
    @DisplayName("A clock three years ahead: nothing is anonymised, closed, warned or deleted; each held step is named")
    void should_holdEveryStepAboveItsLimit(CapturedOutput output) {
        world.aClass("Pinch pots", "2027-01-12T18:30", 4);
        world.aClass("Glazing", "2027-01-13T18:30", 4);
        for (var name : new String[] {"eve", "uma"}) {
            var id = accounts.customer(name + "@example.com", "Eve Novak", false);
            tx.executeWithoutResult(status -> jdbc.sql("update accounts set adult_confirmed_at = :at where id = :id")
                    .param("at", OffsetDateTime.ofInstant(at("2027-01-04T10:00"), ZoneOffset.UTC))
                    .param("id", id)
                    .update());
        }
        var cara = accounts.customer("cara.li@example.com", "Cara Li", true);
        var dan = accounts.customer("dan.weiss@example.com", "Dan Weiss", true);
        for (var id : new java.util.UUID[] {cara, dan}) {
            retention.active(id, "2027-01-04T10:00");
            retention.warned(id, "2029-01-01T03:00", "2029-01-31T03:00");
        }

        var report = retention.run("2030-06-01T03:00");

        assertThat(report.failures())
                .containsExactly(
                        "anonymise:CeilingExceeded",
                        "close:CeilingExceeded",
                        "warn:CeilingExceeded",
                        "unconfirmed:CeilingExceeded");
        assertThat(world.one("select count(*) from accounts where role = 'CUSTOMER'"))
                .isEqualTo("6");
        assertThat(world.one("select count(*) from classes where identity_removed_at is not null"))
                .isEqualTo("0");
        assertThat(world.outbox()).isEmpty();
        assertThat(world.one("select (last_succeeded_due_at is null)::text || ' ' || (last_error like"
                        + " 'anonymise:Ceiling%')::text from job_runs where job_name = 'daily-run'"))
                .isEqualTo("true true");
        assertThat(output).contains("daily-run step held step=close eligible=2 limit=1", "APP_RETENTION_MAX_CLOSURES");
    }

    @Test
    @DisplayName("At the limit the step runs")
    void should_actAtTheLimit() {
        retention.active(world.ana, "2027-02-01T02:00");
        retention.active(world.ben, "2028-06-01T10:00");

        var report = retention.run("2029-01-01T03:00");

        assertThat(report.failures()).isEmpty();
        assertThat(report.count("warn")).isEqualTo(1);
    }
}
