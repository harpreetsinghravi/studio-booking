package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/** US-32 (FR-68): the waitlist staff see, of an open and of a cancelled class (AC-32.4). */
@IntegrationTest
class ClassWaitlistIT {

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

    @Autowired
    EntityManagerFactory entityManagers;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID cara;
    private UUID pots;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        pots = tx.execute(status -> classes.aClassWithBookings(mira, "Pinch pots", "2027-01-16T10:00", 1, 1));
    }

    private void join(UUID customer) {
        assertThat(app.join(customer, pots).status()).isEqualTo(201);
    }

    private static List<String> rows(JsonNode page) {
        var rows = new ArrayList<String>();
        page.get("content")
                .forEach(row -> rows.add(row.get("position").asInt() + " "
                        + (row.get("customer").isNull()
                                ? "-"
                                : row.get("customer").get("name").asString())));
        return rows;
    }

    @Test
    @DisplayName("AC-32.1 AC-32.2 in join order with contacts; empty when nobody waits")
    void should_listInOrder() {
        assertThat(rows(app.waitlist(mira, pots, "").json())).isEmpty();
        tx.executeWithoutResult(status -> jdbc.sql("update accounts set phone = '555-0101' where id = :id")
                .param("id", ana)
                .update());
        join(ana);
        join(ben);

        var answer = app.waitlist(mira, pots, "");

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        var page = answer.json();
        assertThat(rows(page)).containsExactly("1 Ana Ruiz", "2 Ben Okafor");
        var first = page.get("content").get(0);
        assertThat(first.get("customer").get("email").asString()).isEqualTo("ana@example.com");
        assertThat(first.get("customer").get("phone").asString()).isEqualTo("555-0101");
        assertThat(first.get("source").asString()).isEqualTo("SELF");
        assertThat(first.get("joinedAt").asString()).isEqualTo("2027-01-04T15:00:00Z");
        assertThat(page.get("page").get("totalElements").asInt()).isEqualTo(2);
    }

    @Test
    @DisplayName("AC-32.4 a cancelled class: those waiting when it was cancelled, ranked among them, nobody who left")
    void should_listThoseCancelledWithTheClass() {
        join(cara);
        join(ana);
        join(ben);
        var caras = app.state(cara, pots).json().get("waitlistEntry").get("id").asString();
        assertThat(app.leave(cara, caras).status()).isEqualTo(200);
        assertThat(app.cancelClass(mira, pots).status()).isEqualTo(200);

        var answer = app.waitlist(mira, pots, "");

        assertThat(rows(answer.json())).containsExactly("1 Ana Ruiz", "2 Ben Okafor");
        assertThat(answer.body()).doesNotContain("Cara Li", "cara@example.com");
    }

    @Test
    @DisplayName("positions run across pages; a closed account's row stays without a person")
    void should_pageAndKeepFormerCustomers() {
        join(cara);
        join(ana);
        join(ben);
        tx.executeWithoutResult(
                status -> jdbc.sql("update waitlist_entries set customer_id = null" + " where customer_id = :id")
                        .param("id", ben)
                        .update());

        assertThat(rows(app.waitlist(mira, pots, "?size=2&page=1").json())).containsExactly("3 -");
        assertThat(rows(app.waitlist(mira, pots, "?size=2").json())).containsExactly("1 Cara Li", "2 Ana Ruiz");
        assertThat(rows(app.waitlist(mira, pots, "?page=9").json())).isEmpty();
    }

    @Test
    @DisplayName("K11 a page out of reach and sizes out of range are 400; an unknown class is 404")
    void should_refuseOddRequests() {
        for (var query : List.of("?page=2147483647&size=100", "?page=-1", "?size=0", "?size=101")) {
            var answer = app.waitlist(mira, pots, query);
            assertThat(answer.status()).as(query).isEqualTo(400);
            assertThat(answer.type()).isEqualTo("validation");
        }
        assertThat(app.waitlist(mira, UUID.randomUUID(), "").status()).isEqualTo(404);
        assertThat(app.waitlist(mira, "pots", "").status()).isEqualTo(404);
    }

    private long statements(Supplier<BookingFixture.Answer> request) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.setStatisticsEnabled(true);
        statistics.clear();
        assertThat(request.get().status()).isEqualTo(200);
        var count = statistics.getPrepareStatementCount();
        statistics.setStatisticsEnabled(false);
        return count;
    }

    @Test
    @DisplayName("NFR-01 the waitlist costs the same statements for 2 entries as for 12")
    void should_costTheSameForAnyLength() {
        join(ana);
        join(ben);
        var two = statements(() -> app.waitlist(mira, pots, "?size=50"));
        tx.executeWithoutResult(status -> classes.waiting(pots, 10));

        assertThat(statements(() -> app.waitlist(mira, pots, "?size=50"))).isEqualTo(two);
    }
}
