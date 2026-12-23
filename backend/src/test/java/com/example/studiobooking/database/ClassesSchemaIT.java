package com.example.studiobooking.database;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

/** What the database refuses by itself on classes (data-model.md), and the local sample data. */
@IntegrationTest
class ClassesSchemaIT {

    @Autowired
    JdbcClient jdbc;

    @Autowired
    DataSource dataSource;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    private UUID mira;
    private UUID id;

    @BeforeEach
    void setUp() {
        accounts.reset();
        mira = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        id = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "title = 'ab'                         | ck_classes_title_length",
                "description = 'too short'            | ck_classes_description_length",
                "duration_minutes = 20                | ck_classes_duration",
                "capacity = 31                        | ck_classes_capacity",
                "price_usd = -0.01                    | ck_classes_price",
                "status = 'DRAFT'                     | ck_classes_status",
                "status = 'CANCELLED'                 | ck_classes_cancelled_pair",
                "confirmed_count = 7                  | ck_classes_confirmed_within_capacity",
                "waiting_count = -1                   | ck_classes_waiting_nonneg",
                "teacher_id = gen_random_uuid()       | fk_classes_teacher_id",
                "status = 'CANCELLED', cancelled_at = now(), confirmed_count = 1 | ck_classes_cancelled_empty",
            })
    @DisplayName("ADR-001 each rule of the classes table is enforced by its constraint")
    void should_refuse(String change, String constraint) {
        assertThatThrownBy(() ->
                        tx.executeWithoutResult(status -> jdbc.sql("update classes set " + change + " where id = :id")
                                .param("id", id)
                                .update()))
                .hasMessageContaining(constraint);
    }

    @Test
    @DisplayName("FR-56 a teacher with a class can't be deleted")
    void should_keepTheTeacher() {
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> jdbc.sql("delete from accounts where id = :id")
                        .param("id", mira)
                        .update()))
                .hasMessageContaining("fk_classes_teacher_id");
    }

    @Test
    @DisplayName("NFR-27 the local sample data gives upcoming classes, once")
    void should_seedLocalClasses() {
        accounts.reset();
        tx.executeWithoutResult(status -> {
            var seed = new ResourceDatabasePopulator(
                    new ClassPathResource("db/seed-local/R__seed_local_staff.sql"),
                    new ClassPathResource("db/seed-local/R__seed_local_timetable.sql"),
                    new ClassPathResource("db/seed-local/R__seed_local_timetable.sql"));
            seed.execute(dataSource);
        });

        // C-05 of docs/content/studio-identity.md (title, price, minutes, seats) and the teachers of C-06.
        var upcoming = tx.execute(status -> jdbc.sql("""
                        select concat_ws('|', c.title, c.price_usd, c.duration_minutes, c.capacity, a.name)
                        from classes c join accounts a on a.id = c.teacher_id
                        where c.start_at > now() order by c.start_at""").query(String.class).list());
        assertThat(upcoming)
                .containsExactly(
                        "Wheel throwing basics|45.00|120|8|Mira Chen",
                        "Pinch pots|35.00|120|6|Mira Chen",
                        "Glazing workshop|40.00|120|8|Olu Adeyemi",
                        "Coil-built vessels|60.00|180|6|Mira Chen",
                        "Tile making and glaze tests|40.00|120|8|Olu Adeyemi");
        assertThat(tx.<Long>execute(status -> classes.count())).isEqualTo(5);
        var british = tx.execute(status -> jdbc.sql(
                        "select count(*) from classes where concat(title, ' ', description) ~* 'centre|colour'")
                .query(Long.class)
                .single());
        assertThat(british).as("US spelling: a Brooklyn studio").isZero();
        accounts.reset();
    }
}
