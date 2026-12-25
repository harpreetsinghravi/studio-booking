package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.sql.SQLException;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

/** What the database refuses or keeps right by itself on the waitlist, tried with plain SQL (ADR-001 §4). */
@IntegrationTest
class WaitlistSchemaIT {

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
    private UUID ben;
    private UUID entry;

    /** A class of one seat, taken by Ben, with Ana waiting. */
    @BeforeEach
    void setUp() {
        accounts.reset();
        var mira = accounts.active(TestAccounts.uniqueEmail("mira"), "Mira Chen", Role.TEACHER);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 1);
        ana = tx.execute(status -> classes.customerWhoNeverSignsIn());
        ben = tx.execute(status -> classes.customerWhoNeverSignsIn());
        tx.executeWithoutResult(status -> classes.booking(pots, ben));
        entry = tx.execute(status -> classes.entry(pots, ana));
    }

    private void sql(String statement) {
        tx.executeWithoutResult(status -> jdbc.sql(statement)
                .param("entry", entry)
                .param("class", pots)
                .param("ana", ana)
                .param("ben", ben)
                .update());
    }

    private String counts() {
        return tx.execute(status -> jdbc.sql(
                        "select concat_ws('|', waiting_count, has_history, version) from classes where id = :id")
                .param("id", pots)
                .query(String.class)
                .single());
    }

    private void refused(String statement, String sqlState) {
        assertThatThrownBy(() -> sql(statement)).satisfies(thrown -> {
            var cause = thrown;
            while (!(cause instanceof SQLException)) {
                cause = cause.getCause();
            }
            assertThat(((SQLException) cause).getSQLState()).isEqualTo(sqlState);
        });
    }

    private static final String END = "update waitlist_entries set status = 'LEFT', ended_at = now() where id = :entry";

    private static final String INSERT = """
            insert into waitlist_entries (id, class_id, customer_id, status, source, joined_at, ended_at)
            values (gen_random_uuid(), :class, %s, '%s', 'SELF', now(), %s)""";

    @Test
    @DisplayName("ADR-001 waiting_count follows the entries, has_history stays, and the version is not touched")
    void should_keepTheCount() {
        assertThat(counts()).isEqualTo("1|t|0");
        sql(END);
        assertThat(counts()).isEqualTo("0|t|0");
        sql("delete from waitlist_entries where id = :entry");
        assertThat(counts()).isEqualTo("0|t|0");

        entry = tx.execute(status -> classes.entry(pots, ana));
        assertThat(counts()).isEqualTo("1|t|0");
        sql("delete from waitlist_entries where id = :entry");
        assertThat(counts()).isEqualTo("0|t|0");
    }

    @Test
    @DisplayName("RULE-02 nobody is booked and waiting for one class: each trigger refuses the second")
    void should_refuseBookedAndWaiting() {
        refused(INSERT.formatted(":ben", "WAITING", "null"), "SB003");
        refused("""
                insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by)
                values (gen_random_uuid(), :class, :ana, 'CONFIRMED', 'SELF', now(), now())""", "SB004");
    }

    @Test
    @DisplayName("RULE-02 one Waiting entry per customer and class; another may follow an ended one")
    void should_allowOneWaitingEntry() {
        refused(INSERT.formatted(":ana", "WAITING", "null"), "23505");
        sql(END);
        sql(INSERT.formatted(":ana", "WAITING", "null"));
        assertThat(counts()).startsWith("1|");
    }

    @Test
    @DisplayName("ADR-001 an entry starts Waiting with a customer")
    void should_guardTheInsert() {
        sql(END);
        refused(INSERT.formatted(":ana", "LEFT", "now()"), "SB020");
        refused(INSERT.formatted("null", "WAITING", "null"), "SB021");
    }

    @ParameterizedTest
    @CsvSource({"PROMOTED", "NOT_PROMOTED", "CANCELLED_BY_STUDIO", "LEFT"})
    @DisplayName("ADR-001 an entry ends once: an ended one takes no other status, Waiting included")
    void should_endOnce(String ended) {
        sql("update waitlist_entries set status = '" + ended + "', ended_at = now() where id = :entry");
        var other = ended.equals("LEFT") ? "PROMOTED" : "LEFT";

        refused("update waitlist_entries set status = '" + other + "' where id = :entry", "SB002");
        refused("update waitlist_entries set status = 'WAITING', ended_at = null where id = :entry", "SB002");
    }

    @Test
    @DisplayName("ADR-001 an entry keeps its class, customer and place; the customer may only be removed")
    void should_guardTheUpdate() {
        refused("update waitlist_entries set class_id = gen_random_uuid() where id = :entry", "SB022");
        refused("update waitlist_entries set customer_id = :ben where id = :entry", "SB023");
        refused("update waitlist_entries set queue_no = 0 where id = :entry", "SB024");
        sql("update waitlist_entries set customer_id = null where id = :entry");
        assertThat(counts()).startsWith("1|");
    }

    @Test
    @DisplayName("FR-63 a class with somebody waiting can't be marked Cancelled, nor can anyone join a cancelled one")
    void should_keepCancelledClassesEmpty() {
        sql("update bookings set status = 'CANCELLED_BY_STUDIO', cancelled_at = now() where class_id = :class");
        var cancel = "update classes set status = 'CANCELLED', cancelled_at = now() where id = :class";
        refused(cancel, "23514");
        sql(END);
        sql(cancel);
        refused(INSERT.formatted(":ana", "WAITING", "null"), "23514");
    }

    @Test
    @DisplayName("FR-44 a booking is by promotion exactly when it names its entry, and an entry gives one booking")
    void should_pairPromotionsWithEntries() {
        sql(END);
        var insert = """
                insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by,
                                      promoted_from_entry_id)
                values (gen_random_uuid(), :class, :ana, '%s', '%s', now(), now(), %s)""";
        sql("update bookings set status = 'CANCELLED_BY_STUDIO', cancelled_at = now() where class_id = :class");
        refused(insert.formatted("CONFIRMED", "PROMOTION", "null"), "23514");
        refused(insert.formatted("CONFIRMED", "SELF", ":entry"), "23514");
        sql(insert.formatted("CONFIRMED", "PROMOTION", ":entry"));
        sql("update bookings set status = 'CANCELLED_BY_STUDIO', cancelled_at = now() where class_id = :class"
                + " and status = 'CONFIRMED'");
        refused(insert.formatted("CONFIRMED", "PROMOTION", ":entry"), "23505");
        refused("delete from waitlist_entries where id = :entry", "23001");
    }
}
