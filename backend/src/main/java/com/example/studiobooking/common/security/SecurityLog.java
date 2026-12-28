package com.example.studiobooking.common.security;

import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * One line per event an operator needs to see an attack on accounts (OWASP A09), on the logger {@code security}, with
 * the request's correlation id from the log pattern. Ids only, never a name, email, network address or path. An
 * account is named only for something that happened to it (a right password, a committed change) or that it did.
 */
public final class SecurityLog {

    private static final Logger log = LoggerFactory.getLogger("security");

    private SecurityLog() {}

    public static void success(String event, UUID accountId) {
        log.info("event={} outcome=success account={}", event, accountId);
    }

    /** Expected to happen now and then: many in a short time are the sign of an attack. */
    public static void refused(String event) {
        log.info("event={} outcome=refused", event);
    }

    /** An attempt on something already locked. */
    public static void blocked(String event) {
        log.warn("event={} outcome=blocked", event);
    }

    public static void overLimit(String event) {
        log.warn("event={} outcome=over-limit", event);
    }

    /** A signed-in account asked for something it may not have. */
    public static void denied(String event, @Nullable UUID accountId) {
        log.warn("event={} outcome=denied account={}", event, accountId == null ? "none" : accountId);
    }

    /** A request without a valid CSRF token: mostly an expired session, so not a warning. */
    public static void refusedRequest(String event, @Nullable UUID accountId) {
        log.info("event={} outcome=refused account={}", event, accountId == null ? "none" : accountId);
    }

    /** One account changed another (or itself). Written once the change is committed: nothing for a rollback. */
    public static void changed(String event, UUID actorId, UUID accountId) {
        afterCommit(() -> log.info("event={} outcome=success actor={} account={}", event, actorId, accountId));
    }

    /** Something committed happened to one account, by its owner or by the system. */
    public static void changed(String event, UUID accountId) {
        afterCommit(() -> log.info("event={} outcome=success account={}", event, accountId));
    }

    /** A staff action on a class that reaches its customers. Written once it is committed. */
    public static void changedClass(String event, UUID actorId, UUID classId) {
        afterCommit(() -> log.info("event={} outcome=success actor={} class={}", event, actorId, classId));
    }

    private static void afterCommit(Runnable line) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            line.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                line.run();
            }
        });
    }
}
