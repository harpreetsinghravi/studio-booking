package com.example.studiobooking.classes;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

@IntegrationTest
class ClassLocksIT {

    @Autowired
    ClassLocks locks;

    @Autowired
    List<ClassSeatHooks> hooks;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private UUID id;

    @BeforeEach
    void setUp() {
        accounts.reset();
        var mira = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        id = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
        classes.book(id, 4);
        tx.executeWithoutResult(status -> classes.waitingCountWithoutEntries(id, 2));
    }

    private UUID lockWithoutWaiting() {
        return tx.execute(status -> jdbc.sql("select id from classes where id = :id for update nowait")
                .param("id", id)
                .query(UUID.class)
                .single());
    }

    @Test
    @DisplayName("ADR-001 the class lock reads the seats from the database and holds the row until commit")
    void should_lockAndRead() {
        tx.executeWithoutResult(status -> {
            var snapshot = locks.lockForSeatChange(id);

            assertThat(snapshot)
                    .isEqualTo(new ClassSeatSnapshot(
                            id,
                            6,
                            4,
                            2,
                            ClassStatus.SCHEDULED,
                            TestClasses.studioTime("2027-01-16T10:00").toInstant(),
                            null));
            var other = CompletableFuture.supplyAsync(this::lockWithoutWaiting);
            assertThatThrownBy(other::get)
                    .isInstanceOf(ExecutionException.class)
                    .hasMessageContaining("could not obtain lock");
        });
        assertThat(lockWithoutWaiting()).isEqualTo(id);
    }

    @Test
    @DisplayName("ADR-001 an unknown class is not found, and locking outside a transaction is a programming error")
    void should_refuseMisuse() {
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> locks.lockForSeatChange(UUID.randomUUID())))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> locks.lockForSeatChange(id)).isInstanceOf(IllegalTransactionStateException.class);
    }

    @Test
    @DisplayName("ADR-001 the booking module is the one seat port")
    void should_haveOnePort() {
        assertThat(hooks)
                .singleElement()
                .satisfies(hook ->
                        assertThat(hook.getClass().getPackageName()).isEqualTo("com.example.studiobooking.booking"));
    }
}
