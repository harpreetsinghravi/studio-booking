package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Two classes hold the same two people in opposite order and both get two new seats at the same moment (ADR-001 §2).
 * The test holds both accounts until both commands wait for one. Taking them in queue order, each command would then
 * get one and want the other's: PostgreSQL breaks the deadlock and the command is run again, which its log line shows.
 * Different teachers edit, so that no staff row puts the two commands in line first.
 */
@IntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class TwoClassPromotionConcurrencyIT {

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Test
    @DisplayName("FR-61 NFR-04 the same people promoted in two classes at once: no deadlock, queue order kept")
    void should_promoteInBothWithoutDeadlock(CapturedOutput output) throws Exception {
        accounts.reset();
        var app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var jo = accounts.active("jo@example.com", "Jo Park", Role.TEACHER);
        var ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        var ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 1);
        var wheel = classes.scheduled(jo, "Wheel basics", "2027-01-17T10:00", 1);
        tx.executeWithoutResult(status -> {
            classes.book(pots, 1);
            classes.book(wheel, 1);
            classes.entry(pots, ana);
            classes.entry(pots, ben);
            classes.entry(wheel, ben);
            classes.entry(wheel, ana);
        });

        List<Supplier<BookingFixture.Answer>> raises = List.of(
                () -> app.edit(mira, pots, "Pinch pots", "2027-01-16T10:00", 120, 3),
                () -> app.edit(jo, wheel, "Wheel basics", "2027-01-17T10:00", 120, 3));
        var answers = new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("select id from accounts where id in (:ids) order by id for update")
                                .param("ids", List.of(ana, ben))
                                .query(UUID.class)
                                .list(),
                        raises);

        assertThat(answers)
                .allSatisfy(
                        answer -> assertThat(answer.status()).as(answer.body()).isEqualTo(200));
        assertThat(output).doesNotContain("running the command again");
        assertThat(promotedInOrder(pots)).containsExactly(ana, ben);
        assertThat(promotedInOrder(wheel)).containsExactly(ben, ana);
    }

    /** Who was promoted, in the order the bookings were made. */
    private List<UUID> promotedInOrder(UUID classId) {
        return tx.execute(status ->
                jdbc.sql("""
                        select customer_id from bookings
                        where class_id = :class and source = 'PROMOTION' order by booked_at, ctid""").param("class", classId).query(UUID.class).list());
    }
}
