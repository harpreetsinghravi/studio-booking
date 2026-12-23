package com.example.studiobooking.common.persistence;

import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Runs a whole command in its own transaction and reruns it when PostgreSQL gave up on a lock ({@code 55P03}), broke
 * a deadlock ({@code 40P01}) or could not serialise ({@code 40001}) (ADR-001 §3): three attempts in all, then the
 * failure reaches the API as 503 busy. Only for commands that take a class lock, and only for commands that are safe
 * to rerun because they read everything again under that lock.
 */
@Component
public class TransactionRetry {

    static final int ATTEMPTS = 3;

    private static final Logger log = LoggerFactory.getLogger(TransactionRetry.class);

    private final TransactionTemplate transaction;

    public TransactionRetry(PlatformTransactionManager transactionManager) {
        this.transaction = new TransactionTemplate(transactionManager);
    }

    public <T> T execute(Supplier<T> command) {
        // Inside an outer transaction a rerun would reuse the one that has already failed.
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("TransactionRetry must start the transaction itself");
        }
        for (int attempt = 1; ; attempt++) {
            try {
                return transaction.execute(status -> command.get());
            } catch (PessimisticLockingFailureException e) {
                if (attempt == ATTEMPTS) {
                    throw e;
                }
                log.info("Lock not obtained, running the command again (attempt {} of {})", attempt + 1, ATTEMPTS);
            }
        }
    }
}
