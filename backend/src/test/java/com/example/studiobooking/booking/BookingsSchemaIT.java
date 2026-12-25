package com.example.studiobooking.booking;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

/** What the database refuses or keeps right by itself on bookings, tried with plain SQL (ADR-001 §4). */
@IntegrationTest
class BookingsSchemaIT {

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    private UUID pots;
    private UUID ana;
    private UUID booking;

    @BeforeEach
    void setUp() {
        accounts.reset();
        var mira = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 2);
        ana = tx.execute(status -> classes.customerWhoNeverSignsIn());
        booking = tx.execute(status -> classes.booking(pots, ana));
    }

    private void sql(String statement) {
        tx.executeWithoutResult(status -> jdbc.sql(statement)
                .param("booking", booking)
                .param("class", pots)
                .param("customer", ana)
                .update());
    }

    private String seats() {
        return tx.execute(status -> jdbc.sql(
                        "select concat_ws('|', confirmed_count, has_history, version) from classes where id = :id")
                .param("id", pots)
                .query(String.class)
                .single());
    }

    @Test
    @DisplayName("ADR-001 deleting a Confirmed booking gives its seat back; deleting a cancelled one changes nothing")
    void should_giveTheSeatBackOnDelete() {
        assertThat(seats()).startsWith("1|");
        sql("delete from bookings where id = :booking");
        assertThat(seats()).startsWith("0|");

        booking = tx.execute(status -> classes.booking(pots, ana));
        cancelBooking();
        assertThat(seats()).startsWith("0|");
        sql("delete from bookings where id = :booking");
        assertThat(seats()).startsWith("0|");
    }

    private void cancelBooking() {
        sql("update bookings set status = 'CANCELLED_BY_CUSTOMER', cancelled_at = now() where id = :booking");
    }

    private static final String INSERT = """
            insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by, cancelled_at)
            values (gen_random_uuid(), :class, %s, '%s', '%s', now(), now(), %s)""";

    @Test
    @DisplayName("ADR-001 trg_bookings_counts counts Confirmed bookings and records history, not as an edit")
    void should_keepTheCounters() {
        assertThat(seats()).isEqualTo("1|t|0");

        cancelBooking();
        assertThat(seats()).isEqualTo("0|t|0");
        sql("update bookings set cancelled_by = :customer where id = :booking");
        assertThat(seats()).isEqualTo("0|t|0");
    }

    @Test
    @DisplayName("NFR-03 ck_classes_confirmed_within_capacity makes a booking over capacity impossible")
    void should_refuseOverbooking() {
        tx.executeWithoutResult(status -> classes.book(pots, 1));

        assertThatThrownBy(() -> tx.executeWithoutResult(status -> classes.book(pots, 1)))
                .hasMessageContaining("ck_classes_confirmed_within_capacity");
        assertThat(seats()).isEqualTo("2|t|0");
    }

    @Test
    @DisplayName("ADR-001 ck_classes_cancelled_empty: nothing Confirmed on a Cancelled class, from either side")
    void should_keepCancelledClassesEmpty() {
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> classes.cancel(pots)))
                .hasMessageContaining("ck_classes_cancelled_empty");
        cancelBooking();
        tx.executeWithoutResult(status -> classes.cancel(pots));

        assertThatThrownBy(() -> tx.executeWithoutResult(status -> classes.booking(pots, ana)))
                .hasMessageContaining("ck_classes_cancelled_empty");
    }

    @Test
    @DisplayName("FR-29 one Confirmed booking per customer and class; after a cancellation another is possible")
    void should_allowOneConfirmedBooking() {
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> classes.booking(pots, ana)))
                .hasMessageContaining("uq_bookings_class_customer_confirmed");
        cancelBooking();

        tx.executeWithoutResult(status -> classes.booking(pots, ana));
        assertThat(seats()).isEqualTo("1|t|0");
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                ":customer | CANCELLED_BY_STAFF | SELF   | now() | a booking starts as CONFIRMED",
                "null      | CONFIRMED          | SELF   | null  | a new booking has a customer",
                ":customer | CONFIRMED          | ONLINE | null  | ck_bookings_source",
                ":customer | CONFIRMED          | SELF   | now() | ck_bookings_cancelled_pair"
            })
    @DisplayName("ADR-001 a new booking is Confirmed, somebody's, and consistent")
    void should_refuseABadInsert(String customer, String state, String source, String cancelledAt, String refusal) {
        cancelBooking();

        assertThatThrownBy(() -> sql(INSERT.formatted(customer, state, source, cancelledAt)))
                .hasMessageContaining(refusal);
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "status = 'CONFIRMED', cancelled_at = null | a cancelled booking does not change status",
                "status = 'CANCELLED_BY_STUDIO'            | a cancelled booking does not change status",
                "class_id = gen_random_uuid()              | a booking does not change class",
                "customer_id = gen_random_uuid()           | a booking does not change customer",
                "status = 'LOST'                           | a cancelled booking does not change status"
            })
    @DisplayName("ADR-001 trg_bookings_guard: a status ends once, and class and customer never change")
    void should_refuseAChange(String change, String refusal) {
        cancelBooking();

        assertThatThrownBy(() -> sql("update bookings set " + change + " where id = :booking"))
                .hasMessageContaining(refusal);
    }

    @Test
    @DisplayName("FR-84 deleting the account leaves the booking and its seat, without the person")
    void should_anonymiseOnAccountDeletion() {
        sql("delete from accounts where id = :customer");

        var row = tx.execute(status ->
                jdbc.sql("select customer_id, status from bookings").query().singleRow());
        assertThat(row).containsEntry("customer_id", null).containsEntry("status", "CONFIRMED");
        assertThat(seats()).isEqualTo("1|t|0");
    }

    @Test
    @DisplayName("FR-65 a class with a booking can't be deleted")
    void should_keepTheClass() {
        assertThatThrownBy(() -> sql("delete from classes where id = :class"))
                .hasMessageContaining("fk_bookings_class_id");
    }

    @Test
    @DisplayName("RULE-04 a fixture booking's cancel-by is 24 hours before the start")
    void should_holdTheCancelByTime() {
        var cancelBy = tx.execute(status -> jdbc.sql("select cancel_by from bookings")
                .query(java.time.OffsetDateTime.class)
                .single());

        assertThat(cancelBy.toInstant())
                .isEqualTo(studioTime("2027-01-15T10:00").toInstant());
    }
}
