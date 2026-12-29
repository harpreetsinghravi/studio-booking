package com.example.studiobooking.privacy;

import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

/** The daily run for tests of other packages: run now, whether or not the slot has been served. */
public final class DailyRunTrigger {

    private DailyRunTrigger() {}

    /** Does nothing when a run is under way. */
    public static void run(ApplicationContext context) {
        var jdbc = context.getBean(JdbcClient.class);
        context.getBean(TransactionTemplate.class)
                .executeWithoutResult(status -> jdbc.sql("update job_runs set last_succeeded_due_at = null where id in"
                                + " (select id from job_runs where job_name = 'daily-run' for update skip locked)")
                        .update());
        context.getBean(DailyRun.class).runIfDue();
    }
}
