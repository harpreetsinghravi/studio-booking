package com.example.studiobooking.common.jobs;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Writes a job's run log to its {@code job_runs} row (ADR-002). Each call is its own short transaction, so a
 * failing job still records the failure. The error text is a class name or code, never a message that could hold
 * an address (NFR-16).
 */
@Component
public class JobRunRecorder {

    private final JdbcClient jdbc;
    private final Clock clock;

    JobRunRecorder(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional
    public void started(String jobName) {
        var now = now();
        jdbc.sql("update job_runs set last_started_at = :now, updated_at = :now where job_name = :job")
                .param("now", now)
                .param("job", jobName)
                .update();
    }

    @Transactional
    public void succeeded(String jobName) {
        var now = now();
        jdbc.sql("update job_runs set last_succeeded_at = :now, last_error = null, updated_at = :now"
                        + " where job_name = :job")
                .param("now", now)
                .param("job", jobName)
                .update();
    }

    @Transactional
    public void failed(String jobName, String errorCode) {
        var now = now();
        jdbc.sql("update job_runs set last_failed_at = :now, last_error = left(:error, 200), updated_at = :now"
                        + " where job_name = :job")
                .param("now", now)
                .param("error", errorCode)
                .param("job", jobName)
                .update();
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
    }
}
