package com.example.studiobooking.common.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class TransactionRetryTest {

    private final PlatformTransactionManager transactions = mock();
    private final TransactionRetry retry = new TransactionRetry(transactions);
    private final AtomicInteger runs = new AtomicInteger();

    private String failing(int times) {
        if (runs.incrementAndGet() <= times) {
            throw new CannotAcquireLockException("held");
        }
        return "done";
    }

    @Test
    @DisplayName("NFR-01 a command that loses a lock is run again, each time in a new transaction")
    void should_runAgain() {
        assertThat(retry.execute(() -> failing(2))).isEqualTo("done");
        assertThat(runs).hasValue(3);
        verify(transactions, times(2)).rollback(null);
        verify(transactions).commit(null);
    }

    @Test
    @DisplayName("NFR-01 after three attempts the lock failure is passed on")
    void should_giveUp() {
        assertThatThrownBy(() -> retry.execute(() -> failing(9))).isInstanceOf(CannotAcquireLockException.class);
        assertThat(runs).hasValue(3);
    }

    @Test
    @DisplayName("NFR-01 any other failure is not rerun")
    void should_notRerunOtherFailures() {
        assertThatThrownBy(() -> retry.execute(() -> {
                    runs.incrementAndGet();
                    throw new IllegalArgumentException("no");
                }))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(runs).hasValue(1);
    }

    @Test
    @DisplayName("NFR-01 it refuses to run inside another transaction, where a rerun could not work")
    void should_refuseAnOuterTransaction() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertThatThrownBy(() -> retry.execute(() -> failing(0))).isInstanceOf(IllegalStateException.class);
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
        assertThat(runs).hasValue(0);
    }
}
