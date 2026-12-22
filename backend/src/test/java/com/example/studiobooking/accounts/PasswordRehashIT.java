package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

/** The encoder upgrade at sign-in never overwrites a password set since the old hash was read. */
@IntegrationTest
class PasswordRehashIT {

    @Autowired
    AccountRepository repository;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TransactionTemplate tx;

    private String hashOf(UUID id) {
        return tx.execute(status -> repository.findById(id).orElseThrow().getPasswordHash());
    }

    @Test
    @DisplayName("FR-21 a rehash of a password that was replaced in between changes nothing")
    void should_keepTheNewerPassword() {
        var id = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        var read = hashOf(id);
        tx.executeWithoutResult(status -> repository.replacePasswordHash(id, read, "{noop}newer"));

        var updated = tx.execute(status -> repository.replacePasswordHash(id, read, "{noop}rehash-of-the-old-one"));

        assertThat(updated).isZero();
        assertThat(hashOf(id)).isEqualTo("{noop}newer");
    }
}
