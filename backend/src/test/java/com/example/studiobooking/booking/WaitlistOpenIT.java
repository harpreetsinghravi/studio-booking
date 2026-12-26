package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import com.example.studiobooking.support.TestPrincipals;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** {@code waitlistOpen} and {@code promotionCutoff}: the server's word on when a waitlist closes (ADR-003). */
@IntegrationTest
class WaitlistOpenIT {

    private static final String CUTOFF = "2027-01-16T13:00:00Z";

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
    WaitlistClosure closure;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID pots;
    private String entry;

    @BeforeEach
    void setUp() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        pots = tx.execute(status -> classes.aClassWithBookings(mira, "Pinch pots", "2027-01-16T10:00", 1, 1));
        var joined = app.join(ana, pots).json();
        assertThat(joined.get("waitlistOpen").asBoolean()).isTrue();
        assertThat(joined.get("classInfo").get("promotionCutoff").asString()).isEqualTo(CUTOFF);
        entry = joined.get("id").asString();
    }

    @ParameterizedTest
    @CsvSource({"2027-01-16T07:59:59, true", "2027-01-16T08:00:00, false", "2027-01-16T08:00:01, false"})
    @DisplayName("FR-33 a waiting place is open until the cut-off, to the second, wherever it is shown")
    void should_closeAtTheCutoff(String now, boolean open) {
        app.now(now);

        var one = app.entry(ana, entry).json();
        var state = app.state(ana, pots).json().get("waitlistEntry");
        var item = app.items(ana, "scope=UPCOMING").json().get("content").get(0);

        for (var shown : new tools.jackson.databind.JsonNode[] {one, state, item.get("waitlistEntry")}) {
            assertThat(shown.get("status").asString()).isEqualTo("WAITING");
            assertThat(shown.get("waitlistOpen").asBoolean()).isEqualTo(open);
            assertThat(shown.get("classInfo").get("promotionCutoff").asString()).isEqualTo(CUTOFF);
        }
        assertThat(item.get("classInfo").get("promotionCutoff").asString()).isEqualTo(CUTOFF);
    }

    @Test
    @DisplayName("FR-45 after the job, and after leaving, a place is not open")
    void should_notBeOpenOnceEnded() {
        app.now("2027-01-16T08:00:01");
        closure.closeDue();

        var ended = app.entry(ana, entry).json();

        assertThat(ended.get("status").asString()).isEqualTo("NOT_PROMOTED");
        assertThat(ended.get("waitlistOpen").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("FR-43 a place that was left is not open, though the class's waitlist still is")
    void should_notBeOpenOnceLeft() {
        assertThat(app.leave(ana, entry).json().get("waitlistOpen").asBoolean()).isFalse();
    }

    @Test
    @DisplayName("FR-59 the staff list and the roster carry the cut-off")
    void should_giveStaffTheCutoff() {
        var teacher = TestPrincipals.signedInAt(mira, Role.TEACHER, clock.instant());

        var list = app.send(get("/api/v1/staff/classes?period=UPCOMING").with(teacher));
        var roster = app.roster(mira, pots);

        assertThat(list.json().get("content").get(0).get("promotionCutoff").asString())
                .isEqualTo(CUTOFF);
        assertThat(roster.json().get("classInfo").get("promotionCutoff").asString())
                .isEqualTo(CUTOFF);
    }
}
