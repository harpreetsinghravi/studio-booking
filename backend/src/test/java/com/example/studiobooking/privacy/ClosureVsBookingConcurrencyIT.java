package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.close;
import static com.example.studiobooking.privacy.PrivacyWorld.join;
import static com.example.studiobooking.privacy.PrivacyWorld.type;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Closing against what else can happen to the account at the same moment (ADR-006, design-critic D2.1). The order is
 * forced: the test holds a row, the requests queue for it in the order given, and then the test lets go. Never a 500,
 * and nothing held by nobody.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ClosureVsBookingConcurrencyIT {

    @Autowired
    RestTestClient client;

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

    private PrivacyWorld world;
    private LockWaits locks;
    private UUID pots;
    private ApiSession ana;
    private ApiSession mira;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() {
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        locks = new LockWaits(jdbc, tx);
        pots = world.aClass("Pinch pots", "2027-01-16T10:00", 2);
        ana = world.signIn(world.anaEmail);
        mira = world.signIn(world.miraEmail);
    }

    private Runnable holdClass() {
        return () -> jdbc.sql("select id from classes where id = ? for update")
                .param(pots)
                .query(UUID.class)
                .single();
    }

    private void assertNothingHeldByNobody() {
        assertThat(
                        world.one(
                                "select (select count(*) from bookings where status = 'CONFIRMED' and customer_id is null)"
                                        + " + (select count(*) from waitlist_entries where status = 'WAITING' and customer_id is null)"))
                .isEqualTo("0");
        assertThat(world.one(
                        "select confirmed_count - (select count(*) from bookings b where b.class_id = c.id"
                                + " and b.status = 'CONFIRMED') from classes c where c.id = ?",
                        pots))
                .isEqualTo("0");
        assertThat(world.one("select count(*) from accounts where id = ?", world.ana))
                .isEqualTo("0");
        assertThat(world.one(
                        "select count(*) from bookings where customer_id = ? or created_by = ?" + " or updated_by = ?",
                        world.ana,
                        world.ana,
                        world.ana))
                .isEqualTo("0");
    }

    @Test
    @DisplayName("Staff book Ana into a class she holds nothing in, committing while she closes: the closure finds the"
            + " new class, starts again and cancels it")
    void should_cancelAStaffBookingThatCommitsFirst() throws Exception {
        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> PrivacyWorld.bookFor(mira, pots, world.ana), () -> close(ana)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(201, 204);
        assertNothingHeldByNobody();
        assertThat(world.strings("select status from bookings")).containsExactly("CANCELLED_BY_CUSTOMER");
        assertThat(world.outbox()).containsExactlyInAnyOrder("BOOKING_CONFIRMED SKIPPED", "ACCOUNT_CLOSED PENDING");
    }

    @Test
    @DisplayName("Closing first: the staff booking is refused and nothing is stored")
    void should_refuseAStaffBookingAfterTheClosure() throws Exception {
        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> close(ana), () -> PrivacyWorld.bookFor(mira, pots, world.ana)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 422);
        assertThat(type(answers.get(1))).isEqualTo("customer-not-active");
        assertNothingHeldByNobody();
        assertThat(world.strings("select status from bookings")).isEmpty();
    }

    @Test
    @DisplayName(
            "design-critic D2.1 Ana books a class she holds nothing in while her account closes: the booking first,"
                    + " and the closure cancels it")
    void should_cancelHerOwnBookingThatCommitsFirst() throws Exception {
        var tab = world.signIn(world.anaEmail);

        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> tab.post("/api/v1/me/bookings", Map.of("classId", pots.toString())), () -> close(ana)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(201, 204);
        assertNothingHeldByNobody();
        assertThat(world.strings("select status from bookings")).containsExactly("CANCELLED_BY_CUSTOMER");
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/v1/me/bookings", "/api/v1/me/waitlist-entries"})
    @DisplayName("design-critic D2.1 the closure first: her own booking or join answers 401 session-ended")
    void should_endTheSessionOfARequestBehindTheClosure(String path) throws Exception {
        var tab = world.signIn(world.anaEmail);
        if (path.endsWith("entries")) {
            tx.executeWithoutResult(status -> classes.book(pots, 2));
        }

        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> close(ana), () -> tab.post(path, Map.of("classId", pots.toString()))));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 401);
        assertThat(type(answers.get(1))).isEqualTo("session-ended");
        assertNothingHeldByNobody();
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/v1/me/bookings", "/api/v1/me/waitlist-entries"})
    @DisplayName("OI-Q14 behind her closure, a booking of a full class or a join of a free one is told that the account"
            + " is gone, not what the class holds")
    void should_checkTheAccountBeforeTheSeats(String path) throws Exception {
        var tab = world.signIn(world.anaEmail);
        // Full for a booking, free seats for a join: either would be refused for its seat.
        if (path.endsWith("bookings")) {
            tx.executeWithoutResult(status -> classes.book(pots, 2));
        }

        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> close(ana), () -> tab.post(path, Map.of("classId", pots.toString()))));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 401);
        assertThat(type(answers.get(1))).isEqualTo("session-ended");
        assertNothingHeldByNobody();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName(
            "Closing first: her cancellation, or leaving the waitlist, behind it answers 401 session-ended, not 404")
    void should_endTheSessionOfACancellationBehindTheClosure(boolean booked) throws Exception {
        var tab = world.signIn(world.anaEmail);
        if (!booked) {
            tx.executeWithoutResult(status -> classes.book(pots, 2));
        }
        var path = booked
                ? "/api/v1/me/bookings/" + book(ana, pots) + "/cancel"
                : "/api/v1/me/waitlist-entries/" + join(ana, pots) + "/leave";

        var answers = locks.behind(
                holdClass(), List.<Supplier<ApiSession.Answer>>of(() -> close(ana), () -> tab.post(path, null)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 401);
        assertThat(type(answers.get(1))).isEqualTo("session-ended");
        assertNothingHeldByNobody();
    }

    @Test
    @DisplayName("Two closes at once: one closes, the other finds an ended session; one email and one record")
    void should_closeOnce() throws Exception {
        var other = world.signIn(world.anaEmail);

        var answers = locks.behindRowOf(
                world.anaEmail, List.<Supplier<ApiSession.Answer>>of(() -> close(ana), () -> close(other)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 401);
        assertThat(type(answers.get(1))).isEqualTo("session-ended");
        assertThat(world.outbox()).containsExactly("ACCOUNT_CLOSED PENDING");
        assertThat(world.one("select count(*) from account_closures")).isEqualTo("1");
    }

    @Test
    @DisplayName("Staff cancel Ben while Ana waits and closes: she is promoted and then released, or never promoted")
    void should_releaseASeatPromotedMeanwhile() throws Exception {
        var ben = world.signIn(world.benEmail);
        var bens = book(ben, pots);
        tx.executeWithoutResult(status -> classes.book(pots, 1));
        join(ana, pots);

        var answers = locks.behind(
                holdClass(),
                List.<Supplier<ApiSession.Answer>>of(
                        () -> mira.post("/api/v1/staff/bookings/" + bens + "/cancel", null), () -> close(ana)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(200, 204);
        assertNothingHeldByNobody();
        assertThat(world.strings("select status || ' ' || source from bookings where source = 'PROMOTION'"))
                .containsExactly("CANCELLED_BY_CUSTOMER PROMOTION");
        assertThat(world.outbox()).contains("SEAT_PROMOTED SKIPPED").doesNotContain("SEAT_PROMOTED PENDING");
    }

    @Test
    @DisplayName("NFR-04 the seat a closure frees goes to the waitlist, not to somebody booking at that moment")
    void should_promoteBeforeAnybodyBooks() throws Exception {
        var ben = world.signIn(world.benEmail);
        book(ana, pots);
        tx.executeWithoutResult(status -> classes.book(pots, 1));
        join(ben, pots);
        var cara = accounts.customer("cara.li@example.com", "Cara Li", true);
        var third = world.signIn("cara.li@example.com");

        var answers = locks.behind(
                holdClass(),
                List.<Supplier<ApiSession.Answer>>of(
                        () -> close(ana), () -> third.post("/api/v1/me/bookings", Map.of("classId", pots.toString()))));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 409);
        assertNothingHeldByNobody();
        assertThat(world.one("select count(*) from bookings where customer_id = ?", cara))
                .isEqualTo("0");
        assertThat(world.one("select status from bookings where customer_id = ?", world.ben))
                .isEqualTo("CONFIRMED");
    }

    @Test
    @DisplayName("The studio cancels the class while Ana closes: both go through, and she hears of the cancellation")
    void should_closeBesideAClassCancellation() throws Exception {
        book(ana, pots);

        var answers = locks.behind(
                holdClass(),
                List.<Supplier<ApiSession.Answer>>of(
                        () -> mira.post("/api/v1/staff/classes/" + pots + "/cancel", null), () -> close(ana)));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(200, 204);
        assertNothingHeldByNobody();
        assertThat(world.strings("select status from bookings")).containsExactly("CANCELLED_BY_STUDIO");
        assertThat(world.outbox()).contains("CLASS_CANCELLED PENDING", "ACCOUNT_CLOSED PENDING");
    }

    @Test
    @DisplayName("A sign-in that commits just before the closure gets a session that is dead at its next request")
    void should_endASessionOpenedMeanwhile() throws Exception {
        var newcomer = new ApiSession(client).fetchCsrf();

        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> newcomer.post(
                                "/api/v1/auth/login",
                                Map.of("email", world.anaEmail, "password", TestAccounts.PASSWORD)),
                        () -> close(ana)));

        assertThat(answers.get(1).status()).isEqualTo(204);
        assertThat(answers.get(0).status()).isIn(200, 401);
        assertThat(newcomer.get("/api/v1/me/profile").status()).isEqualTo(401);
    }

    @Test
    @DisplayName("A sign-in behind the closure is refused, never an error")
    void should_refuseASignInBehindTheClosure() throws Exception {
        var newcomer = new ApiSession(client).fetchCsrf();

        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> close(ana),
                        () -> newcomer.post(
                                "/api/v1/auth/login",
                                Map.of("email", world.anaEmail, "password", TestAccounts.PASSWORD))));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 401);
    }

    @Test
    @DisplayName("Saving the profile behind the closure answers 401 session-ended, not 412 and not 500")
    void should_refuseAProfileChangeBehindTheClosure() throws Exception {
        var tab = world.signIn(world.anaEmail);
        var etag = tab.get("/api/v1/me/profile").headers().getFirst("ETag");

        var answers = locks.behindRowOf(
                world.anaEmail,
                List.<Supplier<ApiSession.Answer>>of(
                        () -> close(ana),
                        () -> tab.exchange(
                                "PUT", "/api/v1/me/profile", Map.of("name", "Ana R"), Map.of("If-Match", etag))));

        assertThat(answers).extracting(ApiSession.Answer::status).containsExactly(204, 401);
        assertThat(type(answers.get(1))).isEqualTo("session-ended");
    }

    @RepeatedTest(10)
    @DisplayName("Unforced: staff book, Ana books and Ana closes at once, over two classes")
    void should_holdTogether() throws Exception {
        var other = world.aClass("Glazing", "2027-01-17T10:00", 2);
        var tab = world.signIn(world.anaEmail);

        var answers = LockWaits.together(List.<Supplier<ApiSession.Answer>>of(
                () -> PrivacyWorld.bookFor(mira, pots, world.ana),
                () -> tab.post("/api/v1/me/bookings", Map.of("classId", other.toString())),
                () -> close(ana)));

        assertThat(answers.get(2).status()).as(answers.get(2).body()).isEqualTo(204);
        assertThat(answers.get(0).status()).isIn(201, 422);
        assertThat(answers.get(1).status()).isIn(201, 401);
        assertNothingHeldByNobody();
    }
}
