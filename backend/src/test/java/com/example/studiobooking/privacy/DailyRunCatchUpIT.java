package com.example.studiobooking.privacy;

import static org.awaitility.Awaitility.await;

import com.example.studiobooking.Application;
import com.example.studiobooking.support.PostgresContainer;
import java.nio.file.Path;
import java.time.Duration;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * NFR-09 with the application as it starts, jobs on and the real clock: a slot missed while it was down is served by
 * itself. Not a {@code @SpringBootTest}: its jobs must stop with the test.
 */
@Tag("integration")
class DailyRunCatchUpIT {

    @TempDir
    Path volume;

    @Test
    @DisplayName("NFR-09 a missed 03:00 slot is run within 60 s of the start")
    void should_runTheMissedSlot() {
        var database = PostgresContainer.postgres;
        database.start(); // no-op when another test has started it; it belongs to no context of this class
        var args = new String[] {
            "--spring.datasource.url=" + database.getJdbcUrl(),
            "--spring.datasource.username=" + database.getUsername(),
            "--spring.datasource.password=" + database.getPassword(),
            "--server.port=0",
            "--app.closure-log.dir=" + volume
        };
        // First without jobs, to say that the last run was days ago.
        try (var context =
                new SpringApplicationBuilder(Application.class).profiles("test").run(args)) {
            execute(context.getBean(DataSource.class), context.getBean(PlatformTransactionManager.class));
        }
        var withJobs = java.util.Arrays.copyOf(args, args.length + 1);
        withJobs[args.length] = "--app.jobs.enabled=true";

        try (var context =
                new SpringApplicationBuilder(Application.class).profiles("test").run(withJobs)) {
            var jdbc = JdbcClient.create(context.getBean(DataSource.class));
            var transaction = new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            var servedSince = "select count(*) from job_runs where job_name = 'daily-run' and last_succeeded_at is not"
                    + " null and last_succeeded_due_at > now() - interval '2 days'";
            await().atMost(Duration.ofSeconds(60))
                    .until(() -> transaction.execute(status ->
                                    jdbc.sql(servedSince).query(Long.class).single())
                            == 1L);
        }
    }

    private static void execute(DataSource dataSource, PlatformTransactionManager transactions) {
        new TransactionTemplate(transactions)
                .executeWithoutResult(status -> JdbcClient.create(dataSource)
                        .sql(
                                "update job_runs set last_succeeded_at = null, last_succeeded_due_at = now() - interval '3 days'"
                                        + " where job_name = 'daily-run'")
                        .update());
    }
}
