package com.example.studiobooking.database;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.FileSystemResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.support.TransactionTemplate;

/** The load-test seed is public in the repository, so nothing it creates may be usable as a login. */
@IntegrationTest
class PerfSeedIT {

    @Autowired
    DataSource dataSource;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    PasswordEncoder encoder;

    @Autowired
    TestAccounts accounts;

    @BeforeEach
    void seed() {
        accounts.reset();
        tx.executeWithoutResult(status ->
                new ResourceDatabasePopulator(new FileSystemResource("../perf/seed.sql")).execute(dataSource));
    }

    @AfterEach
    void remove() {
        accounts.reset();
    }

    @Test
    @DisplayName("NFR-10 the seed creates the G8 volume, no admin, and no password that anything can match")
    void should_seedNoUsableLogin() {
        assertThat(accounts.count()).isEqualTo(10_200);
        var admins = tx.execute(status -> jdbc.sql("select count(*) from accounts where role = 'ADMIN'")
                .query(Long.class)
                .single());
        assertThat(admins).isZero();
        var hashes = tx.execute(status -> jdbc.sql("select distinct password_hash from accounts")
                .query(String.class)
                .list());
        assertThat(hashes).singleElement().satisfies(hash -> {
            var body = hash.substring(hash.indexOf('}') + 1);
            assertThat(hash).startsWith("{bcrypt}");
            assertThat(encoder.matches(body, hash)).isFalse();
        });
    }
}
