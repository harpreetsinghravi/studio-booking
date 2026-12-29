package com.example.studiobooking.privacy;

import com.example.studiobooking.accounts.AccountRetention;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.util.HashSet;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * What the closure log needs at start-up (ADR-006). Every normal start creates the file if there is none, so that a
 * restore that finds no file has the wrong volume or a lost one. With {@code APP_REPLAY_CLOSURES=true}, the logged
 * closures are applied to the restored database first, and the start fails unless all of them could be: no file, a
 * file or a line that can't be read, or a closure that fails. A replay also takes back every pending inactivity
 * warning, before anything else: the restored database doesn't know who has signed in since the dump. Then closures
 * missing from the log are appended. Its
 * phase is before the web server's and the jobs' start, so nothing is served or sent before it.
 */
@Component
class ClosureStartup implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(ClosureStartup.class);

    private final ClosureLogProperties properties;
    private final ClosureLog closureLog;
    private final ClosureRecords records;
    private final ClosureExport export;
    private final AccountClosure closure;
    private final AccountRetention retention;
    private final Clock clock;
    private volatile boolean running;

    ClosureStartup(
            ClosureLogProperties properties,
            ClosureLog closureLog,
            ClosureRecords records,
            ClosureExport export,
            AccountClosure closure,
            AccountRetention retention,
            Clock clock) {
        this.clock = clock;
        this.properties = properties;
        this.closureLog = closureLog;
        this.records = records;
        this.export = export;
        this.closure = closure;
        this.retention = retention;
    }

    @Override
    public void start() {
        if (properties.replay()) {
            replay();
        }
        check();
        export.exportPending();
        running = true;
    }

    /** Package-private for tests. Returns how many accounts were closed again. */
    int replay() {
        log.warn(
                "closure-replay warnings cleared={}: nobody is deleted for inactivity on a restored database’s word. The"
                        + " daily run warns again, with 30 new days (at every start while APP_REPLAY_CLOSURES is set)",
                retention.clearAllWarnings());
        if (!closureLog.exists()) {
            throw new IllegalStateException("APP_REPLAY_CLOSURES is set but there is no closure log at "
                    + closureLog.file() + ": nothing can be replayed. Is this the right closure-log volume?"
                    + " (docs/ops/runbook.md)");
        }
        var logged = closureLog.read();
        var closed = 0;
        for (var entry : logged.closures()) {
            if (closure.replay(entry.accountId(), entry.closedAt(), entry.reason())) {
                closed++;
            }
        }
        log.warn(
                "closure-replay done logged={} closed={} unreadable={}. Then take APP_REPLAY_CLOSURES out of the env file and run `up -d api`.",
                logged.closures().size(),
                closed,
                logged.unreadable());
        if (logged.unreadable() > 0) {
            throw new IllegalStateException(logged.unreadable()
                    + " line(s) of the closure log could not be read (the readable closures were applied). Repair the"
                    + " file and start again (docs/ops/runbook.md)");
        }
        if (logged.closures().isEmpty()) {
            log.error("closure-replay the closure log is EMPTY: nothing was closed again. If any account was closed"
                    + " since the dump was taken, this is the wrong closure-log volume or a lost one: stop the site"
                    + " (docs/ops/runbook.md)");
        }
        return closed;
    }

    /**
     * Creates the file if there is none and says what is wrong with it. It doesn't stop a normal start: a closure
     * that can't be logged stays in the database and is appended later. Nor does a database error here: the check is a
     * warning, not a reason to keep the site closed.
     */
    private void check() {
        try {
            if (closureLog.createIfMissing()) {
                log.warn("closure-log created, empty. Expected on a new installation only: anywhere else, check that"
                        + " the right closure-log volume is mounted (docs/ops/runbook.md)");
            }
            var lacking = new HashSet<>(records.exportedIds(clock.instant().minus(ClosureLog.KEPT)));
            closureLog.read().closures().forEach(entry -> lacking.remove(entry.accountId()));
            if (!lacking.isEmpty()) {
                log.error(
                        "closure-log lacks closures the database records count={}. Wrong or lost closure-log volume?"
                                + " (docs/ops/runbook.md)",
                        lacking.size());
            }
        } catch (UncheckedIOException e) {
            // The type only, as in ClosureExport.
            log.error(
                    "closure-log not usable error={}: closures are not reaching it",
                    e.getCause().getClass().getSimpleName());
        } catch (RuntimeException e) {
            log.error(
                    "closure-log not checked error={}: whether it is complete is not known",
                    e.getClass().getSimpleName());
        }
    }

    @Override
    public void stop() {
        running = false;
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    @Override
    public int getPhase() {
        return 0;
    }
}
