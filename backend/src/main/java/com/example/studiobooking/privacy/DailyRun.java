package com.example.studiobooking.privacy;

import com.example.studiobooking.accounts.AccountRetention;
import com.example.studiobooking.booking.BookingRecords;
import com.example.studiobooking.classes.ClassRetention;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.Notifications;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.IntSupplier;
import java.util.function.Predicate;
import java.util.function.Supplier;
import javax.sql.DataSource;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The {@code daily-run} job (ADR-002): at 03:00 studio time, and after a start that missed that slot, the eight steps
 * of retention in their order. All rules compare against the time of the run itself. Each unit of work is its own short
 * transaction that reads again what it decides on, so a run can be stopped anywhere and run again. A step or a unit
 * that fails doesn't stop the others; the run is then recorded as failed and its slot stays unserved (unless a step
 * carried work over, below). The
 * {@code job_runs} row is held locked for the whole run, so a second instance does nothing. Logs hold counts and ids,
 * never a name or an address (NFR-16).
 *
 * <p>Two guards, both recorded as a failed run:
 *
 * <ul>
 *   <li>Each step over people has a limit. Warnings and closures take that many, oldest first, and leave the rest to
 *       the next day's run, so that no number of people can stop them for good. The other two do nothing at all.
 *   <li>A served slot that lies in the future means that the clock was ahead when it was stored. That one run only
 *       takes back what is safe to take back: nothing is removed, deleted or sent.
 * </ul>
 */
@Component
@EnableConfigurationProperties(RetentionProperties.class)
class DailyRun {

    static final String JOB = "daily-run";
    static final int BATCH = 100;
    static final Duration OUTBOX_KEPT = Duration.ofDays(30);
    static final Duration TOKENS_KEPT = Duration.ofDays(30);

    /** A timer may fire a moment before 03:00: that still is the run of 03:00. */
    private static final Duration EARLY = Duration.ofMillis(500);

    /** Recorded as {@code last_error} of the run that found a served slot in the future. */
    static final String SLOT_IN_THE_FUTURE = "clock:StoredSlotInTheFuture";

    /** A step that did its limit and left the rest: the slot counts as served, so that the limit is one per day. */
    private static final String BACKLOG = ":Backlog";

    /** A step that did nothing because more were due than its limit. */
    private static final String HELD = ":CeilingExceeded";

    private static final Logger log = LoggerFactory.getLogger(DailyRun.class);

    /**
     * What a run did per step, the steps that didn't go through ({@code step:reason}), and how long each step and its
     * longest transaction took: no lock of a step is held longer than that.
     */
    record Report(
            Instant slot,
            Instant runAt,
            Map<String, Integer> done,
            List<String> failures,
            Map<String, Long> millis,
            Map<String, Long> longestMillis) {

        int count(String step) {
            return done.getOrDefault(step, 0);
        }
    }

    private final DataSource dataSource;
    private final ClassRetention classes;
    private final BookingRecords records;
    private final AccountRetention accounts;
    private final AccountClosure closure;
    private final Notifications notifications;
    private final ClosureRecords closures;
    private final ClosureExport export;
    private final ClosureLog closureLog;
    private final RetentionProperties limits;
    private final StudioTime studioTime;
    private final TransactionRetry retry;
    private final TransactionTemplate transaction;
    private final Clock clock;
    private final AtomicBoolean running = new AtomicBoolean();

    DailyRun(
            DataSource dataSource,
            ClassRetention classes,
            BookingRecords records,
            AccountRetention accounts,
            AccountClosure closure,
            Notifications notifications,
            ClosureRecords closures,
            ClosureExport export,
            ClosureLog closureLog,
            RetentionProperties limits,
            StudioTime studioTime,
            TransactionRetry retry,
            PlatformTransactionManager transactionManager,
            Clock clock) {
        this.dataSource = dataSource;
        this.classes = classes;
        this.records = records;
        this.accounts = accounts;
        this.closure = closure;
        this.notifications = notifications;
        this.closures = closures;
        this.export = export;
        this.closureLog = closureLog;
        this.limits = limits;
        this.studioTime = studioTime;
        this.retry = retry;
        this.transaction = new TransactionTemplate(transactionManager);
        this.clock = clock;
    }

    /** 03:00 exists exactly once on every day, the two clock changes included. */
    @Scheduled(cron = "0 0 3 * * *", zone = "${app.studio.time-zone:America/New_York}")
    void atThree() {
        scheduledRun();
    }

    /** Once after the start: a slot missed while the app was down is served now (NFR-09). */
    @Scheduled(initialDelayString = "PT10S")
    void afterStart() {
        scheduledRun();
    }

    private void scheduledRun() {
        try {
            runIfDue();
        } catch (RuntimeException e) {
            // The database was unreachable or similar. The slot stays unserved; the next run catches up.
            log.error("daily-run failed error={}", e.getClass().getSimpleName());
        }
    }

    /**
     * Runs unless the latest slot has been served or a run is under way, here or elsewhere. Package-private for tests
     * (fixed clock).
     */
    Optional<Report> runIfDue() {
        if (!running.compareAndSet(false, true)) {
            return Optional.empty();
        }
        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                return runHolding(connection);
            } finally {
                // Nothing to undo after the commit; before it, this gives the row back.
                connection.rollback();
            }
        } catch (SQLException e) {
            throw new IllegalStateException("daily-run could not hold its job row", e);
        } finally {
            running.set(false);
        }
    }

    private record Served(@Nullable OffsetDateTime due) {}

    private Optional<Report> runHolding(Connection connection) throws SQLException {
        var now = clock.instant();
        // In its own transaction, so that a run that is under way (or died) can be seen; a held row is left alone.
        transaction.executeWithoutResult(status -> JdbcClient.create(dataSource)
                .sql("""
                        update job_runs set last_started_at = :now, updated_at = :now
                        where id in (select id from job_runs where job_name = :job for update skip locked)""")
                .param("now", ts(now))
                .param("job", JOB)
                .update());
        var job = JdbcClient.create(new SingleConnectionDataSource(connection, true));
        var served = job.sql("select last_succeeded_due_at from job_runs where job_name = :job for update skip locked")
                .param("job", JOB)
                .query((row, index) -> new Served(row.getObject(1, OffsetDateTime.class)))
                .optional()
                .orElse(null);
        var slot = studioTime.latestDailyRun(now.plus(EARLY));
        if (served == null) {
            return Optional.empty();
        }
        var due = served.due();
        var last = due == null ? null : due.toInstant();
        var clockFault = last != null && last.isAfter(slot);
        if (last != null && !clockFault && !last.isBefore(slot)) {
            return Optional.empty();
        }
        if (clockFault) {
            log.error(
                    "daily-run clock fault storedSlot={} currentSlot={}. The clock was ahead when the last run was"
                            + " stored, or is behind now. This run removes, deletes and sends nothing; the next one"
                            + " runs all steps. Check the server’s clock (docs/ops/runbook.md)",
                    last,
                    slot);
        }
        var report = steps(slot, now.isBefore(slot) ? slot : now, clockFault);
        record(job, report);
        connection.commit();
        return Optional.of(report);
    }

    private void record(JdbcClient job, Report report) {
        var finished = ts(clock.instant());
        if (report.failures().stream()
                .anyMatch(failure -> failure.equals(SLOT_IN_THE_FUTURE) || failure.endsWith(BACKLOG))) {
            // Failed, so that somebody looks, but served, also when something else failed beside it: the next run is
            // tomorrow's, not the next start's, or each start would take another full limit. A success time from the
            // future goes, or it would hide a job that no longer runs.
            job.sql("""
                            update job_runs set last_failed_at = :now, last_error = left(:error, 200),
                                last_succeeded_due_at = :slot,
                                last_succeeded_at = case when last_succeeded_at > :now then null
                                    else last_succeeded_at end,
                                updated_at = :now
                            where job_name = :job""")
                    .param("now", finished)
                    .param("slot", ts(report.slot()))
                    .param("error", String.join(",", report.failures()))
                    .param("job", JOB)
                    .update();
        } else if (report.failures().isEmpty()) {
            job.sql("""
                            update job_runs set last_succeeded_at = :now, last_succeeded_due_at = :slot,
                                last_error = null, updated_at = :now
                            where job_name = :job""")
                    .param("now", finished)
                    .param("slot", ts(report.slot()))
                    .param("job", JOB)
                    .update();
        } else {
            job.sql("""
                            update job_runs set last_failed_at = :now, last_error = left(:error, 200), updated_at = :now
                            where job_name = :job""")
                    .param("now", finished)
                    .param("error", String.join(",", report.failures()))
                    .param("job", JOB)
                    .update();
        }
    }

    /** The eight steps of ADR-002, in its order. With a clock fault only those that keep or secure data run. */
    private Report steps(Instant slot, Instant runAt, boolean clockFault) {
        var started = System.nanoTime();
        var report = new Report(
                slot, runAt, new LinkedHashMap<>(), new ArrayList<>(), new LinkedHashMap<>(), new LinkedHashMap<>());
        if (clockFault) {
            report.failures().add(SLOT_IN_THE_FUTURE);
            clearWarnings(report, runAt);
        } else {
            allSteps(report, runAt);
        }
        step(report, "closure-log", () -> closureLog(report, runAt.minus(ClosureLog.KEPT)));
        log.info(
                "daily-run done slot={} runAt={} done={} failures={} durationMs={} stepMs={} longestTransactionMs={}",
                slot,
                runAt,
                report.done(),
                report.failures(),
                millisSince(started),
                report.millis(),
                report.longestMillis());
        return report;
    }

    private void clearWarnings(Report report, Instant runAt) {
        step(
                report,
                "clear-warnings",
                () -> inBatches(report, "clear-warnings", () -> accounts.clearStaleWarnings(runAt, BATCH)));
    }

    private void allSteps(Report report, Instant runAt) {
        held(
                report,
                "anonymise",
                "MAX_CLASSES",
                limits.maxClasses(),
                () -> classes.identityDue(runAt),
                id -> retry.execute(() -> anonymise(id, runAt)));
        clearWarnings(report, runAt);
        paced(
                report,
                "close",
                limits.maxClosures(),
                () -> accounts.dueForDeletion(runAt),
                id -> closure.closeForInactivity(id, runAt));
        paced(
                report,
                "warn",
                limits.maxWarnings(),
                () -> accounts.dueForWarning(runAt),
                id -> accounts.warn(id, runAt));
        held(
                report,
                "unconfirmed",
                "MAX_UNCONFIRMED",
                limits.maxUnconfirmed(),
                () -> accounts.unconfirmedDue(runAt),
                id -> accounts.deleteUnconfirmed(id, runAt));
        step(
                report,
                "emails",
                () -> inBatches(report, "emails", () -> notifications.purgeFinished(runAt.minus(OUTBOX_KEPT), BATCH)));
        step(
                report,
                "tokens",
                () -> inBatches(report, "tokens", () -> accounts.purgeTokens(runAt.minus(TOKENS_KEPT), BATCH)));
    }

    private void step(Report report, String name, IntSupplier work) {
        var started = System.nanoTime();
        try {
            report.done().put(name, work.getAsInt());
        } catch (RuntimeException e) {
            // The type only: an exception message can quote row values (NFR-16).
            var error = e.getClass().getSimpleName();
            report.failures().add(name + ":" + error);
            log.error("daily-run step failed step={} error={}", name, error);
        } finally {
            report.millis().put(name, millisSince(started));
        }
    }

    private static long millisSince(long nanos) {
        return Duration.ofNanos(System.nanoTime() - nanos).toMillis();
    }

    /** A step that can't be taken back and had no warning before it: above its limit it does nothing at all. */
    private void held(
            Report report, String name, String variable, int limit, Supplier<List<UUID>> due, Predicate<UUID> unit) {
        step(report, name, () -> {
            var ids = due.get();
            if (ids.size() > limit) {
                report.failures().add(name + HELD);
                log.error(
                        "daily-run step held step={} eligible={} limit={}. Nothing was done in this step. Check the"
                                + " server’s clock and the database, then raise APP_RETENTION_{} and run"
                                + " `up -d api` (docs/ops/runbook.md)",
                        name,
                        ids.size(),
                        limit,
                        variable);
                return 0;
            }
            return units(report, name, ids, limit, unit);
        });
    }

    /**
     * Warnings and closures: at most {@code limit} of them, those waiting longest first, the rest at the next day's
     * run. Somebody left alone once the row is held, or a unit that fails, doesn't use up the limit.
     */
    private void paced(Report report, String name, int limit, Supplier<List<UUID>> due, Predicate<UUID> unit) {
        step(report, name, () -> units(report, name, due.get(), limit, unit));
    }

    /** One unit at a time, until {@code limit} of them have acted. */
    private int units(Report report, String name, List<UUID> ids, int limit, Predicate<UUID> unit) {
        var done = 0;
        var tried = 0;
        String error = null;
        for (var id : ids) {
            if (done == limit) {
                break;
            }
            tried++;
            var started = System.nanoTime();
            try {
                if (unit.test(id)) {
                    done++;
                }
            } catch (RuntimeException e) {
                error = e.getClass().getSimpleName();
                log.error("daily-run unit failed step={} id={} error={}", name, id, error);
            } finally {
                report.longestMillis().merge(name, millisSince(started), Math::max);
            }
        }
        if (error != null) {
            report.failures().add(name + ":" + error);
        }
        if (tried < ids.size()) {
            report.failures().add(name + BACKLOG);
            log.error(
                    "daily-run step over limit step={} eligible={} limit={} done={} left={}. The rest follows at the"
                            + " next daily runs (docs/ops/runbook.md)",
                    name,
                    ids.size(),
                    limit,
                    done,
                    ids.size() - tried);
        }
        return done;
    }

    private boolean anonymise(UUID classId, Instant runAt) {
        if (!classes.lockIfIdentityDue(classId, runAt)) {
            return false;
        }
        var now = clock.instant();
        records.forgetClass(classId, now);
        classes.recordIdentityRemoved(classId, now);
        return true;
    }

    private static int inBatches(Report report, String name, IntSupplier batch) {
        var total = 0;
        int done;
        do {
            var started = System.nanoTime();
            done = batch.getAsInt();
            report.longestMillis().merge(name, millisSince(started), Math::max);
            total += done;
        } while (done == BATCH);
        return total;
    }

    /**
     * Appends what is missing first, then drops what is older than any backup, in the file and the table. Nothing is
     * dropped by a run that holds back a step or has found the clock wrong: the cut-off comes from that clock, and a
     * dropped line can't be had again.
     */
    private int closureLog(Report report, Instant cutoff) {
        export.exportPending();
        var pruned = 0;
        if (report.failures().stream()
                .anyMatch(failure ->
                        failure.endsWith(HELD) || failure.endsWith(BACKLOG) || failure.equals(SLOT_IN_THE_FUTURE))) {
            log.warn("closure-log not pruned: this run holds back a step");
        } else {
            closureLog.prune(cutoff);
            pruned = closures.prune(cutoff);
        }
        if (!closures.notExported().isEmpty()) {
            throw new IllegalStateException("closures are not reaching the closure log");
        }
        return pruned;
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
