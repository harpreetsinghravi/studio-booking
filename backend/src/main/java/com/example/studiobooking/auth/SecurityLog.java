package com.example.studiobooking.auth;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * One line per event an operator needs to see an attack on accounts (OWASP A09), with the request's correlation id
 * from the log pattern. Never an email or network address (NFR-16): only the account id, and that only for something
 * that happened to the account (a right password, an emailed link, a committed change).
 */
final class SecurityLog {

    private static final Logger log = LoggerFactory.getLogger("security");

    private SecurityLog() {}

    static void success(String event, UUID accountId) {
        log.info("event={} outcome=success account={}", event, accountId);
    }

    /** Expected to happen now and then: many in a short time are the sign of an attack. */
    static void refused(String event) {
        log.info("event={} outcome=refused", event);
    }

    static void blocked(String event) {
        log.warn("event={} outcome=blocked", event);
    }

    static void overLimit(String event) {
        log.warn("event={} outcome=over-limit", event);
    }
}
