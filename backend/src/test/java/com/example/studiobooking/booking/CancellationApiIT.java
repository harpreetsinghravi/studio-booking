package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** US-20 to US-23 through the whole application on PostgreSQL. */
@IntegrationTest
class CancellationApiIT {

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

    @Autowired
    EntityManagerFactory entityManagers;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID pots;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        // Saturday 16 January 2027, 10:00 in New York: cancel-by Friday 10:00.
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
    }

    private String book(UUID customer, UUID classId) {
        var answer = app.book(customer, classId);
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return answer.json().get("id").asString();
    }

    private String statusOf(String bookingId) {
        return tx.execute(status -> jdbc.sql("select status from bookings where id = cast(:id as uuid)")
                .param("id", bookingId)
                .query(String.class)
                .single());
    }

    private List<String> templatesTo(String email) {
        return outbox.rowsTo(email).stream()
                .map(mail -> (String) mail.get("template"))
                .toList();
    }

    private long statements(Supplier<BookingFixture.Answer> request) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        var answer = request.get();
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        return statistics.getPrepareStatementCount();
    }

    @Test
    @DisplayName("AC-21.1 AC-21.5 cancelling at 09:59 frees the seat, emails the customer only, and she can rebook")
    void should_cancelAndRebook() {
        var id = book(ana, pots);
        app.now("2027-01-15T09:59:00");

        var answer = app.cancel(ana, id);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("status").asString()).isEqualTo("CANCELLED_BY_CUSTOMER");
        assertThat(answer.json().get("cancelledAt").asString()).isEqualTo("2027-01-15T14:59:00Z");
        assertThat(answer.json().get("cancellableOnline").asBoolean()).isFalse();
        app.assertSeats(pots, 0);
        assertThat(app.details(pots).json().get("seatsLeft").asInt()).isEqualTo(6);
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED", "BOOKING_CANCELLED");
        assertThat(templatesTo("mira@example.com")).isEmpty();
        UUID cancelledBy = tx.execute(status ->
                jdbc.sql("select cancelled_by from bookings").query(UUID.class).single());
        assertThat(cancelledBy).isEqualTo(ana);

        var again = book(ana, pots);

        assertThat(again).isNotEqualTo(id);
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("AC-21.2 AC-21.3 allowed at 10:00:00, refused at 10:00:01 with the studio's phone; a repeat is 200")
    void should_holdTheLine() {
        var hers = book(ana, pots);
        var his = book(ben, pots);

        app.now("2027-01-15T10:00:00");
        var atTheLine = app.cancel(ana, hers);
        app.now("2027-01-15T10:00:01");
        var late = app.cancel(ben, his);
        var repeat = app.cancel(ana, hers);

        assertThat(atTheLine.status()).as(atTheLine.body()).isEqualTo(200);
        assertThat(late.status()).isEqualTo(422);
        assertThat(late.type()).isEqualTo("too-late-to-cancel");
        assertThat(late.json().get("detail").asString())
                .isEqualTo("Too late to cancel online. Please contact the studio.");
        assertThat(late.json().get("studioPhone").asString()).isNotBlank();
        assertThat(statusOf(his)).isEqualTo("CONFIRMED");
        assertThat(repeat.status()).isEqualTo(200);
        assertThat(repeat.json()).isEqualTo(atTheLine.json());
        app.assertSeats(pots, 1);
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED", "BOOKING_CANCELLED");
    }

    @Test
    @DisplayName("NFR-05 two presses of Cancel at once: both 200, one seat freed, one email")
    void should_cancelOnceOnADoubleSubmit() throws Exception {
        var id = book(ana, pots);
        List<Supplier<BookingFixture.Answer>> presses = List.of(() -> app.cancel(ana, id), () -> app.cancel(ana, id));

        var answers = new LockWaits(jdbc, tx).behind(() -> app.lockClass(pots), presses);

        assertThat(answers).extracting(BookingFixture.Answer::status).containsExactly(200, 200);
        app.assertSeats(pots, 0);
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED", "BOOKING_CANCELLED");
    }

    @Test
    @DisplayName("AC-20.4 AC-21.4 another customer's booking answers like one that does not exist, with no detail")
    void should_hideOthersBookings() {
        var his = book(ben, pots);
        var nothing = UUID.randomUUID();

        for (var answers : List.of(
                List.of(app.mine(ana, his), app.mine(ana, nothing)),
                List.of(app.cancel(ana, his), app.cancel(ana, nothing)))) {
            var foreign = answers.getFirst();
            assertThat(foreign.status()).isEqualTo(404);
            assertThat(foreign.type()).isEqualTo("not-found");
            assertThat(foreign.json().get("detail").asString())
                    .isEqualTo(answers.getLast().json().get("detail").asString());
            assertThat(foreign.body()).doesNotContain("Pinch pots", "Ben", "CONFIRMED");
        }
        assertThat(statusOf(his)).isEqualTo("CONFIRMED");
        assertThat(app.items(ana, "scope=UPCOMING").json().get("content")).isEmpty();
        assertThat(app.items(ana, "scope=PAST").json().get("content")).isEmpty();
        assertThat(app.mine(ben, his).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("AC-20.3 nothing booked is an empty page")
    void should_listNothing() {
        var empty = app.items(ana, "scope=UPCOMING");

        assertThat(empty.status()).isEqualTo(200);
        assertThat(empty.json().get("content")).isEmpty();
        assertThat(empty.json().get("page").get("totalElements").asInt()).isZero();
    }

    @Test
    @DisplayName("FR-33 FR-34 upcoming in start order, past newest first, paged, in as many statements for 1 as for 9")
    void should_listMyBookings() {
        var first = book(ana, pots);
        var one = statements(() -> app.items(ana, "scope=UPCOMING"));
        var later = IntStream.range(17, 25)
                .mapToObj(day -> classes.scheduled(mira, "Glazing " + day, "2027-01-" + day + "T10:00", 6))
                .map(classId -> book(ana, classId))
                .toList();
        app.cancel(ana, later.getLast());

        assertThat(statements(() -> app.items(ana, "scope=UPCOMING"))).isEqualTo(one);
        // The signed-in account, the caller's bookings, their waitlist entries, the classes and the teachers' names.
        assertThat(one).isLessThanOrEqualTo(5);
        var page = app.items(ana, "scope=UPCOMING&size=2").json();
        assertThat(page.get("page").get("totalElements").asInt()).isEqualTo(8);
        assertThat(page.get("page").get("totalPages").asInt()).isEqualTo(4);
        var item = page.get("content").get(0);
        assertThat(item.propertyNames())
                .containsExactlyInAnyOrder("kind", "id", "classInfo", "sortAt", "booking", "waitlistEntry");
        assertThat(item.get("kind").asString()).isEqualTo("BOOKING");
        assertThat(item.get("id").asString()).isEqualTo(first);
        assertThat(item.get("sortAt").asString()).isEqualTo("2027-01-16T15:00:00Z");
        assertThat(item.get("booking").get("cancelBy").asString()).isEqualTo("2027-01-15T15:00:00Z");
        assertThat(item.get("waitlistEntry").isNull()).isTrue();
        assertThat(page.get("content").get(1).get("classInfo").get("title").asString())
                .isEqualTo("Glazing 17");
        var past = app.items(ana, "scope=PAST").json().get("content");
        assertThat(past)
                .singleElement()
                .satisfies(cancelled -> assertThat(
                                cancelled.get("booking").get("status").asString())
                        .isEqualTo("CANCELLED_BY_CUSTOMER"));

        app.now("2027-01-17T10:00");
        var afterTwo = app.items(ana, "scope=PAST").json().get("content");

        assertThat(afterTwo)
                .extracting(each -> each.get("classInfo").get("title").asString())
                .containsExactly("Glazing 24", "Glazing 17", "Pinch pots");
        assertThat(app.items(ana, "scope=UPCOMING")
                        .json()
                        .get("page")
                        .get("totalElements")
                        .asInt())
                .isEqualTo(6);
    }

    @Test
    @DisplayName("AC-20.5 a cancel-by across the March change is the EST instant, 24 elapsed hours before")
    void should_keepTheCancelByAcrossSummerTime() {
        app.now("2027-03-01T12:00");
        var march = classes.scheduled(mira, "Raku", "2027-03-14T10:00", 6);

        var booking = app.mine(ana, book(ana, march)).json();

        // Sat 13 Mar 2027, 9:00 AM EST.
        assertThat(booking.get("cancelBy").asString()).isEqualTo("2027-03-13T14:00:00Z");
        assertThat(booking.get("classInfo").get("startAt").asString()).isEqualTo("2027-03-14T14:00:00Z");
    }

    @Test
    @DisplayName("AC-22.1 AC-22.2 the roster: contacts, booking time and counts, in as many statements for 1 as for 6")
    void should_showTheRoster() {
        var empty = app.roster(mira, pots).json();
        assertThat(empty.get("bookings")).isEmpty();
        assertThat(empty.get("classInfo").get("confirmedCount").asInt()).isZero();
        tx.executeWithoutResult(status -> jdbc.sql("update accounts set phone = '555-0142' where id = :id")
                .param("id", ana)
                .update());
        var hers = book(ana, pots);
        var one = statements(() -> app.roster(mira, pots));
        app.now("2027-01-04T11:00");
        book(ben, pots);

        var roster = app.roster(mira, pots).json();

        assertThat(roster.propertyNames()).containsExactlyInAnyOrder("classInfo", "bookings", "attendanceWindow");
        assertThat(roster.get("classInfo").get("confirmedCount").asInt()).isEqualTo(2);
        assertThat(roster.get("classInfo").get("capacity").asInt()).isEqualTo(6);
        var rows = roster.get("bookings");
        assertThat(rows).hasSize(2);
        assertThat(rows.get(0).propertyNames())
                .containsExactlyInAnyOrder("bookingId", "customer", "bookedAt", "source", "attendance");
        assertThat(rows.get(0).get("bookingId").asString()).isEqualTo(hers);
        assertThat(rows.get(0).get("bookedAt").asString()).isEqualTo("2027-01-04T15:00:00Z");
        var contact = rows.get(0).get("customer");
        assertThat(contact.propertyNames()).containsExactlyInAnyOrder("id", "name", "email", "phone");
        assertThat(contact.get("name").asString()).isEqualTo("Ana Ruiz");
        assertThat(contact.get("email").asString()).isEqualTo("ana@example.com");
        assertThat(contact.get("phone").asString()).isEqualTo("555-0142");
        assertThat(rows.get(1).get("customer").get("phone").isNull()).isTrue();
        var window = roster.get("attendanceWindow");
        assertThat(window.get("opensAt").asString()).isEqualTo("2027-01-16T15:00:00Z");
        assertThat(window.get("closesAt").asString()).isEqualTo("2027-01-23T15:00:00Z");
        assertThat(window.get("open").asBoolean()).isFalse();

        tx.executeWithoutResult(status -> classes.book(pots, 4));
        assertThat(statements(() -> app.roster(mira, pots))).isEqualTo(one);
        // Five for the roster itself, and the signed-in account.
        assertThat(one).isLessThanOrEqualTo(6);
        app.cancelFor(mira, hers);
        assertThat(app.roster(mira, pots).body()).doesNotContain("Ana Ruiz", "555-0142");
        assertThat(app.roster(mira, UUID.randomUUID()).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("RULE-12 the attendance window is open from the start to 7 days after, both ends included")
    void should_openTheAttendanceWindow() {
        for (var at : List.of("2027-01-16T10:00:00", "2027-01-23T10:00:00")) {
            app.now(at);
            assertThat(app.roster(mira, pots)
                            .json()
                            .get("attendanceWindow")
                            .get("open")
                            .asBoolean())
                    .isTrue();
        }
        for (var at : List.of("2027-01-16T09:59:59", "2027-01-23T10:00:01")) {
            app.now(at);
            assertThat(app.roster(mira, pots)
                            .json()
                            .get("attendanceWindow")
                            .get("open")
                            .asBoolean())
                    .isFalse();
        }
    }

    @Test
    @DisplayName("AC-23.1 staff cancel: Cancelled by staff, the seat is free, the customer is emailed and nobody else")
    void should_cancelForACustomer() {
        var id = book(ana, pots);
        app.now("2027-01-15T18:00");

        var answer = app.cancelFor(mira, id);
        var repeat = app.cancelFor(mira, id);
        var hers = app.cancel(ana, id);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().propertyNames())
                .containsExactlyInAnyOrder(
                        "id", "classId", "customer", "status", "source", "bookedAt", "cancelBy", "cancelledAt");
        assertThat(answer.json().get("status").asString()).isEqualTo("CANCELLED_BY_STAFF");
        assertThat(repeat.json()).isEqualTo(answer.json());
        assertThat(hers.status()).isEqualTo(422);
        assertThat(hers.type()).isEqualTo("booking-not-confirmed");
        app.assertSeats(pots, 0);
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED", "BOOKING_CANCELLED");
        assertThat(outbox.count()).isEqualTo(2);
    }

    @Test
    @DisplayName("AC-23.2 staff cancel is allowed 1 s before the start and refused at it")
    void should_stopStaffAtTheStart() {
        var hers = book(ana, pots);
        var his = book(ben, pots);

        app.now("2027-01-16T09:59:59");
        var before = app.cancelFor(mira, hers);
        app.now("2027-01-16T10:00:00");
        var at = app.cancelFor(mira, his);

        assertThat(before.status()).as(before.body()).isEqualTo(200);
        assertThat(at.status()).isEqualTo(422);
        assertThat(at.type()).isEqualTo("class-started");
        assertThat(statusOf(his)).isEqualTo("CONFIRMED");
        assertThat(app.cancelFor(mira, UUID.randomUUID()).status()).isEqualTo(404);
        app.assertSeats(pots, 1);
    }

    @Test
    @DisplayName("AC-22.4 the contract and the application have no list or export of customers")
    void should_offerNoCustomerList() throws Exception {
        var contract =
                java.nio.file.Files.readString(java.nio.file.Path.of("..", "docs", "design", "api", "openapi.yaml"));
        assertThat(contract.lines().filter(line -> line.startsWith("  /staff/") || line.startsWith("  /admin/")))
                .noneMatch(path -> path.contains("export"))
                // The one way to find a customer is the search of 3c, which needs a query (FR-71).
                .filteredOn(path -> path.contains("customers"))
                .containsExactly("  /staff/customers:");
        // The search asks for its term: without one it lists nobody.
        assertThat(asTeacher("/api/v1/staff/customers").status()).isEqualTo(400);
        for (var path : List.of("/api/v1/staff/bookings", "/api/v1/admin/customers")) {
            assertThat(asTeacher(path).status()).as(path).isIn(403, 404);
        }
    }

    private BookingFixture.Answer asTeacher(String path) {
        return app.send(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path)
                .with(com.example.studiobooking.support.TestPrincipals.signedInAt(
                        mira, Role.TEACHER, clock.instant())));
    }
}
