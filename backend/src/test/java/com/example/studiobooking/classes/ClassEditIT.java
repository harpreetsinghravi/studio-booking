package com.example.studiobooking.classes;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** US-11 to US-14 over real HTTP: the back-office list, one class, its edit and its deletion. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ClassEditIT {

    private static final String LIST = "/api/v1/staff/classes";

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

    @Autowired
    EntityManagerFactory entityManagers;

    private UUID mira;
    private UUID olu;
    private ApiSession teacher;

    @BeforeEach
    void setUp() {
        accounts.reset();
        now("2027-01-07T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);
        teacher = signedIn("mira@example.com");
    }

    private void now(String studioLocal) {
        clock.set(studioTime(studioLocal).toInstant());
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private UUID scheduled(String title, String start) {
        return classes.scheduled(mira, title, start, 8);
    }

    private UUID pots() {
        return scheduled("Pinch pots", "2027-01-16T10:00");
    }

    /** What the form sends back for a fixture class, with these changes. */
    private Map<String, Object> input(Object... changes) {
        var body = new LinkedHashMap<String, Object>();
        body.put("title", "Pinch pots");
        body.put("description", "A fixture class for tests.");
        body.put("startLocal", "2027-01-16T10:00");
        body.put("durationMinutes", 120);
        body.put("teacherId", mira.toString());
        body.put("capacity", 8);
        body.put("priceUsd", null);
        for (int i = 0; i < changes.length; i += 2) {
            body.put((String) changes[i], changes[i + 1]);
        }
        return body;
    }

    private ApiSession.Answer put(UUID id, String ifMatch, Object body) {
        return teacher.exchange("PUT", LIST + "/" + id, body, Map.of("If-Match", ifMatch));
    }

    /** An edit made from version 0. */
    private ApiSession.Answer firstEdit(UUID id, Object body) {
        return put(id, "\"0\"", body);
    }

    private ApiSession.Answer delete(UUID id) {
        return teacher.exchange("DELETE", LIST + "/" + id, null);
    }

    private ApiSession.Answer read(UUID id) {
        return teacher.get(LIST + "/" + id);
    }

    private List<String> titles(String query) {
        var answer = teacher.get(LIST + query);
        assertThat(answer.status()).isEqualTo(200);
        return answer.json()
                .get("content")
                .valueStream()
                .map(row -> row.get("title").asString())
                .toList();
    }

    private static void assertProblem(ApiSession.Answer answer, int status, String type) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        assertThat(answer.json().get("type").asString()).endsWith("/" + type);
    }

    private List<Map<String, Object>> rows() {
        return tx.execute(
                status -> jdbc.sql("select * from classes order by id").query().listOfRows());
    }

    @Test
    @DisplayName("AC-02.1 AC-11.1 upcoming classes come soonest first with their counts, ended ones under recent")
    void should_listBothPeriods() {
        var wheel = scheduled("Wheel throwing basics", "2027-01-12T18:30");
        classes.book(wheel, 8);
        tx.executeWithoutResult(status -> classes.waitingCountWithoutEntries(wheel, 2));
        scheduled("Glazing", "2027-01-09T10:00");
        scheduled("Ended on Tuesday", "2027-01-05T18:30");
        scheduled("Ended on Saturday", "2027-01-02T10:00");
        var cancelled = scheduled("Cancelled one", "2027-01-20T10:00");
        tx.executeWithoutResult(status -> classes.cancel(cancelled));

        assertThat(titles("?period=UPCOMING")).containsExactly("Glazing", "Wheel throwing basics", "Cancelled one");
        assertThat(titles("?period=RECENT")).containsExactly("Ended on Tuesday", "Ended on Saturday");

        var row = teacher.get(LIST + "?period=UPCOMING").json().get("content").get(1);
        assertThat(row.propertyNames())
                .containsExactlyInAnyOrder(
                        "id",
                        "title",
                        "startAt",
                        "startLocal",
                        "durationMinutes",
                        "teacherName",
                        "capacity",
                        "confirmedCount",
                        "waitingCount",
                        "priceUsd",
                        "status",
                        "started");
        assertThat(row.get("confirmedCount").asInt()).isEqualTo(8);
        assertThat(row.get("capacity").asInt()).isEqualTo(8);
        assertThat(row.get("waitingCount").asInt()).isEqualTo(2);
        assertThat(row.get("teacherName").asString()).isEqualTo("Mira Chen");
        assertThat(row.get("startLocal").asString()).isEqualTo("2027-01-12T18:30");
        assertThat(row.get("started").asBoolean()).isFalse();
        var second = teacher.get(LIST + "?period=UPCOMING&page=1&size=2").json();
        assertThat(second.get("content").size()).isEqualTo(1);
        assertThat(second.get("page").get("totalElements").asInt()).isEqualTo(3);
    }

    @Test
    @DisplayName(
            "CR-2 D2 one teacher's classes only, in both periods and in the totals; an id without classes gives none")
    void should_filterByTeacher() {
        var jo = accounts.active("jo@example.com", "Jo Park", Role.TEACHER);
        scheduled("Mira soon", "2027-01-09T10:00");
        scheduled("Mira past", "2027-01-05T18:30");
        classes.scheduled(jo, "Jo soon", "2027-01-10T10:00", 8);
        classes.scheduled(jo, "Jo later", "2027-01-11T10:00", 8);
        classes.scheduled(jo, "Jo past", "2027-01-04T10:00", 8);

        assertThat(titles("?period=UPCOMING&teacherId=" + jo)).containsExactly("Jo soon", "Jo later");
        assertThat(titles("?period=RECENT&teacherId=" + jo)).containsExactly("Jo past");
        assertThat(titles("?period=RECENT")).containsExactly("Mira past", "Jo past");
        var page = teacher.get(LIST + "?period=UPCOMING&size=1&teacherId=" + jo).json();
        assertThat(page.get("page").get("totalElements").asInt()).isEqualTo(2);
        assertThat(titles("?period=UPCOMING&teacherId=" + UUID.randomUUID())).isEmpty();
    }

    @Test
    @DisplayName("CR-2 D2 the price is in the list, and null for a class without one")
    void should_listThePrice() {
        var priced = pots();
        scheduled("Free one", "2027-01-20T10:00");
        assertThat(firstEdit(priced, input("priceUsd", "45.50")).status()).isEqualTo(200);

        var rows = teacher.get(LIST + "?period=UPCOMING").json().get("content");
        assertThat(rows.get(0).get("priceUsd").asString()).isEqualTo("45.50");
        assertThat(rows.get(1).get("priceUsd").isNull()).isTrue();
    }

    @Test
    @DisplayName("AC-11.1 a class moves from upcoming to recent at its start")
    void should_moveAtTheStart() {
        scheduled("Glazing", "2027-01-09T10:00");

        now("2027-01-09T09:59:59");
        teacher = signedIn("mira@example.com");
        assertThat(titles("?period=UPCOMING")).containsExactly("Glazing");
        assertThat(titles("?period=RECENT")).isEmpty();
        now("2027-01-09T10:00:00");
        assertThat(titles("?period=UPCOMING")).isEmpty();
        assertThat(titles("?period=RECENT")).containsExactly("Glazing");
        assertThat(teacher.get(LIST + "?period=RECENT")
                        .json()
                        .get("content")
                        .get(0)
                        .get("started")
                        .asBoolean())
                .isTrue();
    }

    @Test
    @DisplayName("AC-11.2 30 calendar days back, to the second, across a clock change; 31 days ago is gone")
    void should_hideOlderThan30Days() {
        // 14 March 2027 is inside the window: 30 × 24 h would reach back to 09:00 instead of 10:00.
        scheduled("31 days ago", "2027-02-17T10:00");
        scheduled("Within 720 hours only", "2027-02-18T09:30");
        scheduled("One second too old", "2027-02-18T09:59:59");
        scheduled("Exactly 30 days", "2027-02-18T10:00:00");
        scheduled("One second inside", "2027-02-18T10:00:01");

        now("2027-03-20T10:00");
        teacher = signedIn("mira@example.com");

        assertThat(titles("?period=RECENT")).containsExactly("One second inside", "Exactly 30 days");
    }

    @Test
    @DisplayName("AC-11.3 with no classes both lists are empty")
    void should_beEmpty() {
        for (var period : List.of("UPCOMING", "RECENT")) {
            var answer = teacher.get(LIST + "?period=" + period).json();

            assertThat(answer.get("content").size()).isZero();
            assertThat(answer.get("page").get("totalElements").asInt()).isZero();
        }
    }

    @ParameterizedTest
    @CsvSource({"UPCOMING, 2027-01", "RECENT, 2026-12"})
    @DisplayName("AC-11.1 NFR-01 the list costs the same statements for 2 rows as for 11")
    void should_notQueryPerRow(String period, String month) {
        for (int i = 0; i < 12; i++) {
            var other = accounts.active(TestAccounts.uniqueEmail("t" + i), "Teacher " + i, Role.TEACHER);
            classes.scheduled(other, "Class " + i, month + "-" + (10 + i) + "T10:00", 6);
        }

        var two = statements(LIST + "?period=" + period + "&size=2");
        var eleven = statements(LIST + "?period=" + period + "&size=11");

        // The signed-in account, the rows, the count and the teachers' names.
        assertThat(eleven).isEqualTo(two).isLessThanOrEqualTo(4);
    }

    private long statements(String uri) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        assertThat(teacher.get(uri).status()).isEqualTo(200);
        return statistics.getPrepareStatementCount();
    }

    @Test
    @DisplayName("AC-13.1 one class comes with everything a copy is filled from, and its ETag")
    void should_readForEditingAndCopying() {
        var id = pots();
        classes.book(id, 1);

        var answer = read(id);

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.headers().getETag()).isEqualTo("\"0\"");
        var body = answer.json();
        assertThat(body.get("title").asString()).isEqualTo("Pinch pots");
        assertThat(body.get("description").asString()).isEqualTo("A fixture class for tests.");
        assertThat(body.get("durationMinutes").asInt()).isEqualTo(120);
        assertThat(body.get("teacherId").asString()).isEqualTo(mira.toString());
        assertThat(body.get("capacity").asInt()).isEqualTo(8);
        assertThat(body.get("priceUsd").isNull()).isTrue();
        assertThat(body.get("timeLocked").asBoolean()).isTrue();
        assertThat(body.get("hasHistory").asBoolean()).isTrue();
        assertProblem(read(UUID.randomUUID()), 404, "not-found");
    }

    @Test
    @DisplayName("AC-13.2 a copy saved without a start stores nothing and names the start")
    void should_wantAStartForACopy() {
        var answer = teacher.post(LIST, input("startLocal", ""));

        assertThat(answer.status()).isEqualTo(400);
        assertThat(answer.json().get("errors").get(0).get("field").asString()).isEqualTo("startLocal");
        assertThat(answer.json().get("errors").get(0).get("code").asString()).isEqualTo("required");
        assertThat(rows()).isEmpty();
    }

    @Test
    @DisplayName("AC-12.2 a class nobody has booked moves to a new start and length, on the schedule too")
    void should_reschedule() {
        var id = pots();

        var answer = put(id, "\"0\"", input("startLocal", "2027-01-16T11:00", "durationMinutes", 180));

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.headers().getETag()).isEqualTo("\"1\"");
        assertThat(answer.json().get("version").asInt()).isEqualTo(1);
        assertThat(answer.json().get("startAt").asString()).isEqualTo("2027-01-16T16:00:00Z");
        var row = new ApiSession(client)
                .get("/api/v1/classes")
                .json()
                .get("content")
                .get(0);
        assertThat(row.get("startLocal").asString()).isEqualTo("2027-01-16T11:00");
        assertThat(row.get("durationMinutes").asInt()).isEqualTo(180);
        var saved = tx.execute(status -> jdbc.sql("""
                        select updated_by, identity_retained_until = timestamptz '2029-01-16T16:00:00Z' as kept
                        from classes""").query().singleRow());
        assertThat(saved).containsEntry("updated_by", mira).containsEntry("kept", true);
    }

    @Test
    @DisplayName("AC-12.2 title, description, teacher, price and capacity change with people booked and waiting")
    void should_editDetailsOfABookedClass() {
        var id = pots();
        classes.book(id, 5);
        tx.executeWithoutResult(status -> classes.waitingCountWithoutEntries(id, 2));

        var answer = put(
                id,
                "\"0\"",
                input(
                        "title",
                        "Pinch pots and coils",
                        "description",
                        "Now with coil building too.",
                        "teacherId",
                        olu.toString(),
                        "priceUsd",
                        "55.50",
                        "capacity",
                        10));

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.json().get("confirmedCount").asInt()).isEqualTo(5);
        assertThat(answer.json().get("waitingCount").asInt()).isEqualTo(2);
        var shown = new ApiSession(client).get("/api/v1/classes/" + id).json();
        assertThat(shown.get("description").asString()).isEqualTo("Now with coil building too.");
        assertThat(shown.get("teacherName").asString()).isEqualTo("Olu Adeyemi");
        assertThat(shown.get("priceUsd").asString()).isEqualTo("55.50");
        assertThat(shown.get("seatsLeft").asInt()).isEqualTo(5);
    }

    @Test
    @DisplayName("AC-12.1 the description and teacher of a class with 5 bookings change, and nobody is emailed")
    void should_editABookedClassWithoutEmail() {
        var id = tx.execute(
                status -> classes.aClassWithBookings(mira, "Wheel throwing basics", "2027-01-12T18:30", 8, 5));

        var answer = put(
                id,
                "\"0\"",
                input(
                        "title",
                        "Wheel throwing basics",
                        "startLocal",
                        "2027-01-12T18:30",
                        "description",
                        "Now with a trimming session.",
                        "teacherId",
                        olu.toString()));

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        var shown = new ApiSession(client).get("/api/v1/classes/" + id).json();
        assertThat(shown.get("description").asString()).isEqualTo("Now with a trimming session.");
        assertThat(shown.get("teacherName").asString()).isEqualTo("Olu Adeyemi");
        assertThat(shown.get("seatsLeft").asInt()).isEqualTo(3);
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from email_outbox")
                        .query(Long.class)
                        .single()))
                .isZero();
    }

    @Test
    @DisplayName("AC-12.2 saving without a change keeps the version, and seat counters don't move it (ADR-001)")
    void should_keepTheVersion() {
        var id = pots();
        classes.book(id, 2);

        var answer = put(id, "\"0\"", input());

        assertThat(answer.status()).isEqualTo(200);
        assertThat(answer.headers().getETag()).isEqualTo("\"0\"");
    }

    @ParameterizedTest
    @CsvSource({
        "1, 0, startLocal, 2027-01-16T11:00",
        "1, 0, durationMinutes, 180",
        "0, 1, startLocal, 2027-01-16T11:00",
        "0, 1, durationMinutes, 180"
    })
    @DisplayName("AC-12.3 start and length can't change while anyone is booked or waiting")
    void should_refuseANewTime(int confirmed, int waiting, String field, String value) {
        var id = pots();
        classes.book(id, confirmed);
        tx.executeWithoutResult(status -> classes.waitingCountWithoutEntries(id, waiting));
        var before = rows();

        var answer = put(id, "\"0\"", input(field, "durationMinutes".equals(field) ? Integer.valueOf(value) : value));

        assertProblem(answer, 422, "time-locked");
        assertThat(answer.json().get("detail").asString())
                // 3b: interim wording of AC-12.3.
                .isEqualTo("People are booked on this class, so its start time and length can’t be changed."
                        + " Cancelling a class isn’t possible yet.");
        assertThat(rows()).isEqualTo(before);
    }

    @ParameterizedTest
    @CsvSource({"2027-01-16T09:59:59, 200", "2027-01-16T10:00:00, 422", "2027-01-16T10:10:00, 422"})
    @DisplayName("AC-12.4 a class can be edited until 1 s before its start, not at it or after")
    void should_stopAtTheStart(String now, int status) {
        var id = pots();
        now(now);
        teacher = signedIn("mira@example.com");

        var answer = put(id, "\"0\"", input("title", "Pinch pots, renamed"));

        assertThat(answer.status()).as(answer.body()).isEqualTo(status);
        if (status == 422) {
            assertProblem(answer, 422, "class-started");
            assertThat(rows().getFirst()).containsEntry("title", "Pinch pots");
        }
    }

    @Test
    @DisplayName("FR-62 capacity below the bookings is refused with the lowest allowed, equal is accepted")
    void should_checkTheCapacity() {
        var id = pots();
        classes.book(id, 8);

        var answer = put(id, "\"0\"", input("capacity", 6));

        assertProblem(answer, 422, "capacity-below-booked");
        assertThat(answer.json().get("lowestAllowed").asInt()).isEqualTo(8);
        assertThat(answer.json().get("detail").asString()).isEqualTo("8 people are booked. Lowest allowed: 8");
        assertThat(put(id, "\"0\"", input("capacity", 8)).status()).isEqualTo(200);
        assertThat(put(id, "\"0\"", input("capacity", 31)).status()).isEqualTo(400);
    }

    @Test
    @DisplayName("AC-12.2 a cancelled class can't be edited")
    void should_refuseACancelledClass() {
        var id = pots();
        tx.executeWithoutResult(status -> classes.cancel(id));

        assertProblem(put(id, "\"0\"", input("title", "Back again")), 422, "class-cancelled");
    }

    @Test
    @DisplayName("AC-12.2 a stale or missing If-Match changes nothing")
    void should_refuseAStaleEdit() {
        var id = pots();
        assertThat(put(id, "\"0\"", input("title", "First edit")).status()).isEqualTo(200);

        assertProblem(put(id, "\"0\"", input("title", "Second edit")), 412, "stale-version");
        assertProblem(teacher.exchange("PUT", LIST + "/" + id, input()), 428, "if-match-required");
        assertThat(rows().getFirst()).containsEntry("title", "First edit");
    }

    @Test
    @DisplayName("AC-12.2 a new start in the past, skipped, off the grid or a gone teacher are field errors")
    void should_checkTheNewStartAndTeacher() {
        var id = pots();
        var former = accounts.invited(TestAccounts.uniqueEmail("new"), "Not Yet", Role.TEACHER);

        for (var start : Map.of(
                        "2027-01-07T10:00",
                        "start-in-past",
                        "2027-03-14T02:30",
                        "nonexistent-local-time",
                        "2027-11-07T01:30",
                        "ambiguous-local-time",
                        "2027-01-16T10:01",
                        "step",
                        "2027-02-30T10:00",
                        "pattern",
                        "9".repeat(10_000),
                        "pattern")
                .entrySet()) {
            var answer = firstEdit(id, input("startLocal", start.getKey()));

            assertProblem(answer, 400, "validation");
            assertThat(answer.json().get("errors").get(0).get("code").asString())
                    .isEqualTo(start.getValue());
        }
        var answer = firstEdit(id, input("teacherId", former.toString()));
        assertThat(answer.json().get("errors").get(0).get("code").asString()).isEqualTo("teacher-not-active");
        assertThat(firstEdit(id, input("teacherId", UUID.randomUUID().toString()))
                        .status())
                .isEqualTo(400);
        assertThat(rows().getFirst()).containsEntry("version", 0L);
    }

    @Test
    @DisplayName("AC-12.2 very long text is refused field by field, not with a server error")
    void should_refuseVeryLongText() {
        var id = pots();
        var body = input("title", "t".repeat(100_000), "description", "d".repeat(100_000));

        for (var answer : List.of(firstEdit(id, body), teacher.post(LIST, body))) {
            assertProblem(answer, 400, "validation");
            assertThat(answer.json()
                            .get("errors")
                            .valueStream()
                            .map(error -> error.get("field").asString()))
                    .containsExactlyInAnyOrder("title", "description");
        }
        assertThat(firstEdit(UUID.randomUUID(), body).status()).isEqualTo(404);
    }

    @Test
    @DisplayName("AC-14.1 a class that never had a booking is gone from the schedule and the list")
    void should_delete() {
        var id = pots();

        var answer = delete(id);

        assertThat(answer.status()).isEqualTo(204);
        assertThat(answer.body()).isEmpty();
        assertThat(rows()).isEmpty();
        assertThat(titles("?period=UPCOMING")).isEmpty();
        assertThat(new ApiSession(client).get("/api/v1/classes/" + id).status()).isEqualTo(404);
        assertProblem(delete(id), 404, "not-found");
        assertProblem(firstEdit(id, input()), 404, "not-found");
    }

    @Test
    @DisplayName("AC-14.1 a past or cancelled class without history can be deleted too (FR-65)")
    void should_deleteOldOnes() {
        var past = scheduled("Past", "2027-01-05T10:00");
        var cancelled = pots();
        tx.executeWithoutResult(status -> classes.cancel(cancelled));

        assertThat(delete(past).status()).isEqualTo(204);
        assertThat(delete(cancelled).status()).isEqualTo(204);
    }

    @Test
    @DisplayName("AC-14.1 a class that has had a booking is refused and stays (FR-66)")
    void should_keepHistory() {
        var id = pots();
        classes.history(id);

        assertProblem(delete(id), 422, "class-has-history");
        assertThat(rows()).hasSize(1);
    }

    @Test
    @DisplayName(
            "AC-02.5 AC-11.4 AC-12.5 AC-13.3 AC-14.3 a customer and a visitor get no class data and change nothing")
    void should_refuseCustomersAndVisitors() {
        var id = pots();
        classes.book(id, 3);
        tx.executeWithoutResult(status -> classes.waitingCountWithoutEntries(id, 1));
        accounts.customer("ana@example.com", "Ana Ruiz", true);
        var ana = signedIn("ana@example.com");
        var visitor = new ApiSession(client).fetchCsrf();
        var before = rows();

        for (var session : List.of(ana, visitor)) {
            var status = session == ana ? 403 : 401;
            for (var answer : List.of(
                    session.get(LIST + "?period=UPCOMING"),
                    session.get(LIST + "/" + id),
                    session.exchange("PUT", LIST + "/" + id, input("title", "Mine now"), Map.of("If-Match", "\"0\"")),
                    session.exchange("DELETE", LIST + "/" + id, null))) {
                assertThat(answer.status()).isEqualTo(status);
                assertThat(answer.body()).doesNotContain("Pinch pots").doesNotContain("confirmedCount");
                assertThat(answer.headers().getETag()).isNull();
            }
        }
        assertThat(rows()).isEqualTo(before);
    }
}
