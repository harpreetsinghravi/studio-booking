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
        tx.executeWithoutResult(status -> {
            // A request's 10 s are not enough for 30,000 bookings with their triggers on a slow machine (GitHub).
            jdbc.sql("set local statement_timeout = '2min'").update();
            new ResourceDatabasePopulator(new FileSystemResource("../perf/seed.sql")).execute(dataSource);
        });
    }

    @Test
    @DisplayName("NFR-01 the seed creates 8,000 classes, 1,200 of them upcoming, and can be run again")
    void should_seedClasses() {
        seed();
        var counts = tx.execute(status -> jdbc.sql(
                        "select count(*) as every, count(*) filter (where start_at > now()) as upcoming from classes")
                .query()
                .singleRow());

        assertThat(counts).containsEntry("every", 8_000L).containsEntry("upcoming", 1_200L);
    }

    @Test
    @DisplayName("NFR-01 the seed's bookings are real rows that its seat counts agree with, and can be seeded again")
    void should_seedBookingsThatMatchTheCounters() {
        seed();
        var counts = tx.execute(status -> jdbc.sql("""
                        select (select count(*) from bookings) as bookings,
                               count(*) filter (where c.confirmed_count <> (select count(*) from bookings b
                                   where b.class_id = c.id and b.status = 'CONFIRMED')) as wrong,
                               count(*) filter (where c.confirmed_count = c.capacity) as full_classes
                        from classes c""").query().singleRow());

        assertThat((Long) counts.get("bookings")).isGreaterThan(10_000L);
        assertThat(counts).containsEntry("wrong", 0L);
        assertThat((Long) counts.get("full_classes")).isGreaterThan(0L);
    }

    @Test
    @DisplayName("NFR-01 the schedule and the teacher check are answered from their indexes at that volume")
    void should_useTheClassIndexes() {
        assertThat(plan("select id from classes where start_at > now() order by start_at, id limit 20"))
                .contains("ix_classes_start_at");
        assertThat(plan("""
                        select count(*) from classes where teacher_id = (select teacher_id from classes limit 1)
                        and status = 'SCHEDULED' and start_at > now()""")).contains("ix_classes_teacher_id_start_at");
    }

    private String plan(String query) {
        return tx.execute(status -> String.join(
                "\n", jdbc.sql("explain " + query).query(String.class).list()));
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
