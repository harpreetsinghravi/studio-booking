package com.example.studiobooking.privacy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * What the closure log needs at start-up (ADR-006). With {@code APP_REPLAY_CLOSURES=true}, the logged closures are
 * applied to the restored database first; a closure that fails stops the start. Then closures missing from the log are
 * appended. Its phase is before the web server's and the jobs' start, so nothing is served or sent before it.
 */
@Component
class ClosureStartup implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(ClosureStartup.class);

    private final ClosureLogProperties properties;
    private final ClosureLog closureLog;
    private final ClosureExport export;
    private final AccountClosure closure;
    private volatile boolean running;

    ClosureStartup(
            ClosureLogProperties properties, ClosureLog closureLog, ClosureExport export, AccountClosure closure) {
        this.properties = properties;
        this.closureLog = closureLog;
        this.export = export;
        this.closure = closure;
    }

    @Override
    public void start() {
        if (properties.replay()) {
            replay();
        }
        export.exportPending();
        running = true;
    }

    /** Package-private for tests. Returns how many accounts were closed again. */
    int replay() {
        if (!closureLog.directoryExists()) {
            throw new IllegalStateException(
                    "APP_REPLAY_CLOSURES is set but the closure log directory is not there: nothing would be replayed");
        }
        var logged = closureLog.read();
        var closed = 0;
        for (var entry : logged) {
            if (closure.replay(entry.accountId(), entry.closedAt())) {
                closed++;
            }
        }
        log.warn(
                "closure-replay done logged={} closed={}. Restart without APP_REPLAY_CLOSURES.", logged.size(), closed);
        return closed;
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
