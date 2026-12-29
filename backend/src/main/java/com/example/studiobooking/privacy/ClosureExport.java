package com.example.studiobooking.privacy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Appends to the closure log every closure that isn't in it yet: the one just committed, and any that a crash or a
 * full disk kept out earlier. A line may be written twice; applying it twice changes nothing.
 */
@Component
class ClosureExport {

    private static final Logger log = LoggerFactory.getLogger(ClosureExport.class);

    private final ClosureRecords records;
    private final ClosureLog closureLog;

    ClosureExport(ClosureRecords records, ClosureLog closureLog) {
        this.records = records;
        this.closureLog = closureLog;
    }

    /** Never fails the caller: the account is closed already, and the record stays for the next try. */
    synchronized void exportPending() {
        try {
            for (var closure : records.notExported()) {
                closureLog.append(closure.accountId(), closure.closedAt(), closure.reason());
                records.exported(closure.accountId());
            }
        } catch (RuntimeException e) {
            // The type only: a message may hold a path or a row.
            log.error("closure-log append failed error={}", e.getClass().getSimpleName());
        }
    }
}
