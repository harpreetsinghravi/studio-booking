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
    @DisplayName("NFR-01 the seed creates 8,000 classes, 1,200 of them upcoming, and 100 over 24 months old, and can be"
            + " run again")
    void should_seedClasses() {
        seed();
        var counts = tx.execute(status -> jdbc.sql(
                        "select count(*) as every, count(*) filter (where start_at > now()) as upcoming from classes")
                .query()
                .singleRow());

        assertThat(counts).containsEntry("every", 8_100L).containsEntry("upcoming", 1_200L);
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

    @Test
    @DisplayName("The seed holds waitlist places, attendance marks and something for every step of the daily run")
    void should_seedWhatTheDailyRunNeeds() {
        var counts = tx.execute(status -> jdbc.sql("""
                        select (select count(*) from waitlist_entries where status = 'WAITING') as waiting,
                               (select count(*) from attendance_marks) as marks,
                               (select count(*) from classes where identity_retained_until < now()) as old_classes,
                               (select count(*) from accounts where deletion_due_at <= now()) as due,
                               (select count(*) from accounts where status = 'ACTIVE' and deletion_due_at is null
                                    and email_confirmed_at <= now() - interval '23 months') as to_warn,
                               (select count(*) from accounts where status = 'UNCONFIRMED'
                                    and adult_confirmed_at <= now() - interval '7 days') as lapsed,
                               (select count(*) from email_outbox
                                    where finished_at < now() - interval '30 days') as old_emails,
                               (select count(*) from account_tokens
                                    where expires_at < now() - interval '30 days') as old_tokens""").query().singleRow());

        assertThat(counts)
                .containsEntry("old_classes", 100L)
                .containsEntry("due", 250L)
                .containsEntry("to_warn", 120L)
                .containsEntry("lapsed", 200L)
                .containsEntry("old_emails", 20_000L)
                .containsEntry("old_tokens", 1_000L);
        assertThat((Long) counts.get("waiting")).isPositive();
        assertThat((Long) counts.get("marks")).isGreaterThan(10_000L);
    }

    @AfterEach
    void remove() {
        accounts.reset();
    }

    @Test
    @DisplayName("NFR-10 the seed creates the G8 volume, no admin, and no password that anything can match")
    void should_seedNoUsableLogin() {
        // 10,200 to list and search, and 1,170 at the deadlines of the daily run.
        assertThat(accounts.count()).isEqualTo(11_370);
        var admins = tx.execute(status -> jdbc.sql("select count(*) from accounts where role = 'ADMIN'")
                .query(Long.class)
                .single());
        assertThat(admins).isZero();
        // Unfinished sign-ups have none (the database's own rule), so nothing matches theirs either.
        var hashes = tx.execute(
                status -> jdbc.sql("select distinct password_hash from accounts where status <> 'UNCONFIRMED'")
                        .query(String.class)
                        .list());
        assertThat(hashes).singleElement().satisfies(hash -> {
            var body = hash.substring(hash.indexOf('}') + 1);
            assertThat(hash).startsWith("{bcrypt}");
            assertThat(encoder.matches(body, hash)).isFalse();
        });
    }
}
