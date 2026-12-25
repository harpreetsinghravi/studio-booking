package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** NFR-03: twenty customers, one seat, the same moment; fifty times over (ADR-001 "How races are tested"). */
@IntegrationTest
class LastSeatConcurrencyIT {

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @RepeatedTest(50)
    @DisplayName("AC-19.1 NFR-03 of 20 requests for the last seat exactly one is Confirmed")
    void should_giveTheLastSeatToOnePerson() throws Exception {
        accounts.reset();
        var app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var pots = tx.execute(status -> classes.aClassWithBookings(mira, "Pinch pots", "2027-01-16T10:00", 6, 5));
        List<UUID> customers = tx.execute(status -> IntStream.range(0, 20)
                .mapToObj(i -> classes.customerWhoNeverSignsIn())
                .toList());
        List<Supplier<BookingFixture.Answer>> requests = customers.stream()
                .<Supplier<BookingFixture.Answer>>map(customer -> () -> app.book(customer, pots))
                .toList();

        var answers = LockWaits.together(requests);

        assertThat(answers).filteredOn(answer -> answer.status() == 201).hasSize(1);
        assertThat(answers)
                .filteredOn(answer -> answer.status() == 409)
                .hasSize(19)
                .allSatisfy(answer -> {
                    assertThat(answer.type()).isEqualTo("class-full");
                    assertThat(answer.json().get("detail").asString()).isEqualTo("This class has just filled up.");
                    decidedUnderTheLock(answer);
                });
        app.assertSeats(pots, 6);
        assertThat(outbox.count()).isOne();
    }

    @Test
    @DisplayName("AC-19.1 NFR-03 six bookers seen queueing for the class: the first in the queue gets the last seat")
    void should_serveTheQueue() throws Exception {
        accounts.reset();
        var app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var pots = tx.execute(status -> classes.aClassWithBookings(mira, "Pinch pots", "2027-01-16T10:00", 6, 5));
        List<UUID> customers = tx.execute(status -> IntStream.range(0, 6)
                .mapToObj(i -> classes.customerWhoNeverSignsIn())
                .toList());

        var answers = new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("select id from classes where id = :id for update")
                                .param("id", pots)
                                .query(UUID.class)
                                .single(),
                        customers.stream()
                                .<Supplier<BookingFixture.Answer>>map(customer -> () -> app.book(customer, pots))
                                .toList());

        assertThat(answers.getFirst().status()).isEqualTo(201);
        assertThat(answers.subList(1, 6)).allSatisfy(answer -> {
            assertThat(answer.type()).isEqualTo("class-full");
            decidedUnderTheLock(answer);
        });
        app.assertSeats(pots, 6);
        assertThat(outbox.count()).isOne();
    }

    /**
     * The refusal came from the rule, which read the seats under the lock. The database's own check behind it gives the
     * same answer without this property, so without the lock this fails.
     */
    private static void decidedUnderTheLock(BookingFixture.Answer answer) {
        assertThat(answer.json().path("waitlistOpen").asBoolean())
                .as("waitlistOpen in %s", answer.json())
                .isTrue();
    }
}
