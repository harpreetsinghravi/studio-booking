package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** ADR-001 §7: two seats freed at once, in a command that has the class entity loaded, and three waiting. */
@IntegrationTest
class MultiSeatPromotionIT {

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
    @DisplayName("FR-44 FR-61 8 to 10 with 8 booked and 3 waiting promotes exactly the 2 longest waiting")
    void should_promoteExactlyTwo() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        var app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T09:00");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var wheel = classes.scheduled(mira, "Wheel throwing basics", "2027-01-12T18:30", 8);
        List<UUID> entries = tx.execute(status -> {
            classes.book(wheel, 8);
            return classes.waiting(wheel, 3);
        });

        var answer = app.resize(mira, wheel, 10);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(entries.stream().map(this::status)).containsExactly("PROMOTED", "PROMOTED", "WAITING");
        assertThat(answer.json().get("confirmedCount").asInt()).isEqualTo(10);
        assertThat(answer.json().get("waitingCount").asInt()).isEqualTo(1);
        app.assertSeats(wheel, 10);
    }

    private String status(UUID entryId) {
        return tx.execute(status -> jdbc.sql("select status from waitlist_entries where id = :id")
                .param("id", entryId)
                .query(String.class)
                .single());
    }
}
