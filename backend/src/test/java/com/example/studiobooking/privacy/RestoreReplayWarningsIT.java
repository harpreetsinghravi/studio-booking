package com.example.studiobooking.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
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
 * A dump holds Ana warned; after it was taken she signed in. Restored after her date, the database says she is due.
 */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(properties = "app.closure-log.dir=target/closure-log-restore")
class RestoreReplayWarningsIT {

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
    ClosureStartup startup;

    @Autowired
    ClosureLog closureLog;

    @BeforeEach
    void setUp() {
        closureLog.createIfMissing();
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        retention = new RetentionWorld(world, dailyRun, clock);
        retention.active(world.ben, "2028-06-01T10:00");
        retention.active(world.ana, "2027-02-01T02:00");
    }

    @AfterEach
    void restoreClock() {
        retention.forgetRuns();
        clock.reset();
    }

    @Test
    @DisplayName("NFR-17 the replay takes the warning back: the run after it keeps the account and warns anew")
    void should_neverDeleteOnTheWordOfADump(CapturedOutput output) {
        assertThat(retention.run("2029-01-01T03:00").count("warn")).isEqualTo(1);
        assertThat(retention.warning(world.ana)).isEqualTo("2029-01-31 03:00:00");

        startup.replay();

        assertThat(retention.warning(world.ana)).isEqualTo("none");
        assertThat(world.one("select status || ' ' || coalesce(last_error, '') from email_outbox"))
                .isEqualTo("SKIPPED Restore");
        assertThat(output).contains("closure-replay warnings cleared=1");

        var after = retention.run("2029-03-01T03:00");

        assertThat(after.count("close")).isZero();
        assertThat(after.count("warn")).isEqualTo(1);
        assertThat(retention.exists(world.ana)).isTrue();
        assertThat(retention.warning(world.ana)).isEqualTo("2029-03-31 03:00:00");
    }
}
