package com.example.studiobooking.classes;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** US-08, US-09 and US-10 over real HTTP, on the shared example classes (04-user-stories.md). */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ClassScheduleIT {

    private static final String WHEEL = "Wheel throwing basics";
    private static final String POTS = "Pinch pots";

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

    @BeforeEach
    void setUp() {
        accounts.reset();
        now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
    }

    private void now(String studioLocal) {
        clock.set(studioTime(studioLocal).toInstant());
    }

    private ApiSession signedIn(String email) {
        var session = new ApiSession(client);
        assertThat(session.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        return session;
    }

    private ApiSession.Answer visit(String uri) {
        return new ApiSession(client).get(uri);
    }

    private Map<String, Object> input(Object... overrides) {
        var body = new LinkedHashMap<String, Object>();
        body.put("title", WHEEL);
        body.put("description", "Center, open and pull your first cylinder on the wheel.");
        body.put("startLocal", "2027-01-12T18:30");
        body.put("durationMinutes", 120);
        body.put("teacherId", mira.toString());
        body.put("capacity", 8);
        body.put("priceUsd", "45.00");
        for (int i = 0; i < overrides.length; i += 2) {
            body.put((String) overrides[i], overrides[i + 1]);
        }
        return body;
    }

    private static ApiSession.Answer create(ApiSession session, Object body) {
        return session.post("/api/v1/staff/classes", body);
    }

    private static List<String> titles(ApiSession.Answer schedule) {
        assertThat(schedule.status()).isEqualTo(200);
        return schedule.json()
                .get("content")
                .valueStream()
                .map(row -> row.get("title").asString())
                .toList();
    }

    private static Map<String, String> errors(ApiSession.Answer answer) {
        assertThat(answer.status()).isEqualTo(400);
        assertThat(answer.json().get("type").asString()).endsWith("/validation");
        var result = new LinkedHashMap<String, String>();
        answer.json()
                .get("errors")
                .forEach(error -> assertThat(result.put(
                                error.get("field").asString(),
                                error.get("code").asString() + ": "
                                        + error.get("message").asString()))
                        .as("one message per field")
                        .isNull());
        return result;
    }

    private long stored() {
        return tx.execute(status -> classes.count());
    }

    private static List<String> names(JsonNode object) {
        return new ArrayList<>(object.propertyNames());
    }

    @Test
    @DisplayName("AC-08.1 a created class is Scheduled and on the public schedule with 8 seats left")
    void should_createAndPublish() {
        var teacher = signedIn("mira@example.com");

        var answer = create(teacher, input());

        assertThat(answer.status()).isEqualTo(201);
        var body = answer.json();
        var id = body.get("id").asString();
        assertThat(answer.headers().getLocation().getPath()).isEqualTo("/api/v1/staff/classes/" + id);
        assertThat(answer.headers().getETag()).isEqualTo("\"0\"");
        assertThat(body.get("status").asString()).isEqualTo("SCHEDULED");
        assertThat(body.get("startAt").asString()).isEqualTo("2027-01-12T23:30:00Z");
        assertThat(body.get("endAt").asString()).isEqualTo("2027-01-13T01:30:00Z");
        assertThat(body.get("promotionCutoff").asString()).isEqualTo("2027-01-12T21:30:00Z");
        assertThat(body.get("priceUsd").asString()).isEqualTo("45.00");
        assertThat(body.get("confirmedCount").asInt()).isZero();
        assertThat(body.get("timeLocked").asBoolean()).isFalse();
        assertThat(body.get("createdAt").asString()).isEqualTo("2027-01-04T15:00:00Z");

        var row = visit("/api/v1/classes").json().get("content").get(0);
        assertThat(row.get("id").asString()).isEqualTo(id);
        assertThat(row.get("seatsLeft").asInt()).isEqualTo(8);
        assertThat(row.get("availability").asString()).isEqualTo("AVAILABLE");

        var saved = tx.execute(status -> jdbc.sql("""
                        select created_by, identity_retained_until = timestamptz '2029-01-12T23:30:00Z' as kept
                        from classes""").query().singleRow());
        assertThat(saved.get("created_by")).isEqualTo(mira);
        assertThat(saved.get("kept")).isEqualTo(true);
    }

    @ParameterizedTest
    @CsvSource({"2027-01-04T10:00, 400", "2027-01-04T09:55, 400", "2027-01-04T10:05, 201"})
    @DisplayName("AC-08.2 a start of now or earlier is refused and saves nothing")
    void should_wantAFutureStart(String start, int status) {
        var answer = create(signedIn("mira@example.com"), input("startLocal", start));

        assertThat(answer.status()).isEqualTo(status);
        if (status == 400) {
            assertThat(errors(answer))
                    .containsExactly(Map.entry("startLocal", "start-in-past: Choose a start time in the future"));
            assertThat(stored()).isZero();
        }
    }

    @Test
    @DisplayName("AC-08.3 capacity 31, 20 minutes and a 2-character title each show their range, and nothing is saved")
    void should_showEveryRange() {
        var answer = create(signedIn("mira@example.com"), input("title", "Ab", "durationMinutes", 20, "capacity", 31));

        assertThat(errors(answer))
                .containsOnly(
                        Map.entry("title", "min-length: Title must be 3 to 80 characters"),
                        Map.entry("durationMinutes", "range: Length must be between 30 minutes and 8 hours"),
                        Map.entry("capacity", "range: Capacity must be 1 to 30"));
        assertThat(stored()).isZero();
    }

    @Test
    @DisplayName("AC-08.3 a bad field and a past start are reported in one answer")
    void should_reportTheStartWithTheOtherFields() {
        var answer = create(signedIn("mira@example.com"), input("title", "Ab", "startLocal", "2027-01-01T10:00"));

        assertThat(errors(answer)).containsOnlyKeys("title", "startLocal");
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "title          | 81  | max-length",
                "title          | 80  | ",
                "title          | 3   | ",
                "description    | 9   | min-length",
                "description    | 10  | ",
                "description    | 1000| ",
                "description    | 1001| max-length",
            })
    @DisplayName("AC-08.3 text limits are counted in characters after trimming")
    void should_countCharacters(String field, int length, String code) {
        // An emoji is one character to the contract and the database, two to Java.
        var answer = create(signedIn("mira@example.com"), input(field, "  " + "\uD83C\uDFFA".repeat(length) + "  "));

        if (code == null) {
            assertThat(answer.status()).isEqualTo(201);
        } else {
            assertThat(errors(answer).get(field)).startsWith(code + ":");
        }
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "durationMinutes | 15                 | range",
                "durationMinutes | 495                | range",
                "durationMinutes | 40                 | step",
                "capacity        | 0                  | range",
                "priceUsd        | 45                 | pattern",
                "priceUsd        | -1.00              | pattern",
                "priceUsd        | 1000.00            | pattern",
                "startLocal      | 2027-02-30T10:00   | pattern",
                "startLocal      | 2027-01-12 18:30   | pattern",
                "startLocal      | 9999-12-31T23:55   | pattern",
                "startLocal      | 2027-01-12T18:32   | step",
                "title           | 'Pots\u0000 and pans'  | pattern",
                // Embeddings, overrides and isolates reorder the text around them (both ranges, both fields).
                "title           | 'Pots\u202E and pans'  | pattern",
                "title           | 'Pots\u2067 and pans'  | pattern",
                "description     | 'Make bowls\u202E by hand.' | pattern",
                "description     | 'Make bowls\u2067 by hand.' | pattern",
            })
    @DisplayName("AC-08.3 each field refuses what it can't store, as a field error and never a server error")
    void should_refuseBadValues(String field, String value, String code) {
        Object typed = "durationMinutes".equals(field) || "capacity".equals(field) ? Integer.valueOf(value) : value;

        var answer = create(signedIn("mira@example.com"), input(field, typed));

        assertThat(errors(answer).get(field)).startsWith(code + ":");
        assertThat(stored()).isZero();
    }

    @Test
    @DisplayName("AC-08.3 missing fields are named, a fraction is not rounded and unknown properties are refused")
    void should_refuseMalformedInput() {
        var teacher = signedIn("mira@example.com");

        assertThat(errors(create(teacher, Map.of())))
                .containsOnlyKeys("title", "description", "startLocal", "durationMinutes", "teacherId", "capacity");
        assertThat(create(teacher, input("capacity", 8.5)).status()).isEqualTo(400);
        assertThat(create(teacher, input("status", "CANCELLED")).status()).isEqualTo(400);
        assertThat(stored()).isZero();
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "capacity        | \"8\"",
                "capacity        | \"\"",
                "capacity        | true",
                "durationMinutes | \"120\"",
                "durationMinutes | 120.0",
                "title           | 12345",
                "title           | true",
                "description     | 12345678901.5",
                "startLocal      | 202701121830",
                "priceUsd        | 45",
                "priceUsd        | 45.00",
            })
    @DisplayName("AC-08.3 a value of the wrong JSON type is refused, not converted")
    void should_refuseTheWrongType(String field, String json) {
        var typed = JsonMapper.shared().readTree(json);

        var answer = create(signedIn("mira@example.com"), input(field, typed));

        assertThat(answer.status()).isEqualTo(400);
        assertThat(answer.json().get("type").asString()).endsWith("/bad-request");
        assertThat(stored()).isZero();
    }

    @Test
    @DisplayName("AC-08.3 invisible padding doesn't reach the minimum; spaces at the ends are removed like the form's")
    void should_countOnlyReadableText() {
        var teacher = signedIn("mira@example.com");

        assertThat(errors(create(
                        teacher,
                        input("title", "a\u200B\u200B", "description", "Clay.\u00A0\u00A0\u00A0\u00A0\u00A0"))))
                .containsOnlyKeys("title", "description");
        assertThat(errors(create(teacher, input("title", "a\u00A0\u00A0"))).get("title"))
                .startsWith("min-length:");
        assertThat(stored()).isZero();

        // Joiners and a direction mark inside real text stay.
        var title = "\u0645\u06CC\u200C\u0634\u0648\u062F pots\u200F";
        var created = create(teacher, input("title", "\u00A0\u202F" + title + "\u2007\uFEFF"));

        assertThat(created.status()).isEqualTo(201);
        assertThat(created.json().get("title").asString()).isEqualTo(title);
    }

    @ParameterizedTest
    @CsvSource({"1", "30"})
    @DisplayName("AC-08.4 capacity 1 and capacity 30 are both saved")
    void should_allowTheCapacityLimits(int capacity) {
        var answer = create(signedIn("mira@example.com"), input("capacity", capacity, "priceUsd", null));

        assertThat(answer.status()).isEqualTo(201);
        assertThat(answer.json().get("capacity").asInt()).isEqualTo(capacity);
        assertThat(answer.json().get("priceUsd").isNull()).isTrue();
    }

    @Test
    @DisplayName("AC-08.5 only Active staff are offered and accepted as teacher, ordered by name")
    void should_offerActiveStaffOnly() {
        var olu = accounts.active("owner@example.com", "Olu Adeyemi", Role.ADMIN);
        var gone = accounts.active("jo@example.com", "Jo Gone", Role.TEACHER);
        accounts.setStatus(gone, AccountStatus.DEACTIVATED);
        var invited = accounts.invited("ivy@example.com", "Ivy Invited", Role.TEACHER);
        var ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        var teacher = signedIn("mira@example.com");

        var picker = teacher.get("/api/v1/staff/teachers");

        assertThat(picker.json()
                        .get("content")
                        .valueStream()
                        .map(entry -> entry.get("name").asString()))
                .containsExactly("Mira Chen", "Olu Adeyemi");
        assertThat(names(picker.json().get("content").get(0))).containsExactlyInAnyOrder("id", "name", "role");
        assertThat(picker.body()).doesNotContain("@");

        for (var id : List.of(gone, invited, ana, UUID.randomUUID())) {
            assertThat(errors(create(teacher, input("teacherId", id.toString()))))
                    .containsExactly(Map.entry("teacherId", "teacher-not-active: Choose an active staff member"));
        }
        assertThat(stored()).isZero();
        assertThat(create(teacher, input("teacherId", olu.toString())).status()).isEqualTo(201);
    }

    @Test
    @DisplayName("AC-08.6 a customer or a visitor can create no class")
    void should_refuseNonStaff() {
        accounts.customer("ana@example.com", "Ana Ruiz", true);

        assertThat(create(signedIn("ana@example.com"), input()).status()).isEqualTo(403);
        assertThat(create(new ApiSession(client).fetchCsrf(), input()).status()).isEqualTo(401);
        assertThat(stored()).isZero();
    }

    @ParameterizedTest
    @CsvSource({
        "2027-03-14T02:30, nonexistent-local-time, This time doesn’t exist on Sun 14 Mar 2027 because clocks go "
                + "forward at 2:00 AM. Choose another time."
    })
    @DisplayName("AC-08.7 a skipped time is refused on the start field")
    void should_refuseTheSkippedHour(String start, String code, String message) {
        var answer = create(signedIn("mira@example.com"), input("startLocal", start));

        assertThat(errors(answer)).containsExactly(Map.entry("startLocal", code + ": " + message));
        assertThat(stored()).isZero();
    }

    @Test
    @DisplayName("AC-08.8 a repeated time is refused on the start field")
    void should_refuseTheRepeatedHour() {
        var answer = create(signedIn("mira@example.com"), input("startLocal", "2027-11-07T01:30"));

        assertThat(errors(answer))
                .containsExactly(Map.entry(
                        "startLocal",
                        "ambiguous-local-time: This time happens twice on Sun 7 Nov 2027 because clocks go back at "
                                + "2:00 AM. Choose another time."));
        assertThat(stored()).isZero();
    }

    private UUID wheel() {
        return tx.execute(status -> classes.scheduled(mira, WHEEL, "2027-01-12T18:30", 8));
    }

    private UUID pots() {
        return tx.execute(status -> classes.scheduled(mira, POTS, "2027-01-16T10:00", 6));
    }

    private void seats(UUID id, int confirmed) {
        tx.executeWithoutResult(status -> classes.seats(id, confirmed, 0));
    }

    @Test
    @DisplayName("AC-09.1 the schedule is in start order with time, length, teacher and seats left")
    void should_listInStartOrder() {
        pots();
        seats(wheel(), 5);

        var answer = visit("/api/v1/classes");

        assertThat(titles(answer)).containsExactly(WHEEL, POTS);
        var first = answer.json().get("content").get(0);
        assertThat(first.get("startAt").asString()).isEqualTo("2027-01-12T23:30:00Z");
        assertThat(first.get("startLocal").asString()).isEqualTo("2027-01-12T18:30");
        assertThat(first.get("durationMinutes").asInt()).isEqualTo(120);
        assertThat(first.get("teacherName").asString()).isEqualTo("Mira Chen");
        assertThat(first.get("seatsLeft").asInt()).isEqualTo(3);
        assertThat(answer.json().get("content").get(1).get("seatsLeft").asInt()).isEqualTo(6);
    }

    @Test
    @DisplayName("AC-09.1 a public answer holds only what the contract lists: no staff id or address, no cookie")
    void should_publishNothingElse() {
        var id = wheel();
        var summary = List.of(
                "id",
                "title",
                "startAt",
                "startLocal",
                "endAt",
                "durationMinutes",
                "teacherName",
                "capacity",
                "seatsLeft",
                "status",
                "availability",
                "waitlistOpen",
                "priceUsd",
                "promotionCutoff");
        var details = new ArrayList<>(summary);
        details.addAll(List.of("description", "started", "cancelByIfBookedNow", "cancellableOnlineIfBookedNow"));

        var list = visit("/api/v1/classes");
        var one = visit("/api/v1/classes/" + id);

        assertThat(names(list.json().get("content").get(0))).containsExactlyInAnyOrderElementsOf(summary);
        assertThat(names(one.json())).containsExactlyInAnyOrderElementsOf(details);
        for (var answer : List.of(list, one)) {
            assertThat(answer.body()).doesNotContain(mira.toString()).doesNotContain("example.com");
            assertThat(answer.headers().get("Set-Cookie")).isNull();
        }
    }

    @Test
    @DisplayName("FR-05 RULE-08 a schedule row carries the price, or null, and the time the waitlist closes")
    void should_showPriceAndCutOffOnRows() {
        create(signedIn("mira@example.com"), input());
        pots();

        var rows = visit("/api/v1/classes").json().get("content");

        assertThat(rows.get(0).get("priceUsd").asString()).isEqualTo("45.00");
        // 18:30 in New York is 23:30Z; the cut-off is 2 hours before.
        assertThat(rows.get(0).get("promotionCutoff").asString()).isEqualTo("2027-01-12T21:30:00Z");
        assertThat(rows.get(1).get("priceUsd").isNull()).isTrue();
        assertThat(rows.get(1).get("promotionCutoff").asString()).isEqualTo("2027-01-16T13:00:00Z");
    }

    @Test
    @DisplayName("AC-09.3 one second before the start the class is listed; a microsecond before, still")
    void should_listUntilTheStart() {
        wheel();
        now("2027-01-12T18:29:59");
        assertThat(titles(visit("/api/v1/classes"))).containsExactly(WHEEL);

        clock.set(studioTime("2027-01-12T18:30").toInstant().minus(1, ChronoUnit.MICROS));
        assertThat(titles(visit("/api/v1/classes"))).containsExactly(WHEEL);
    }

    @Test
    @DisplayName("AC-09.4 at the start the class leaves the schedule; its details say it has started")
    void should_dropAtTheStart() {
        var id = wheel();
        now("2027-01-12T18:30:00");

        assertThat(titles(visit("/api/v1/classes"))).isEmpty();
        assertThat(visit("/api/v1/classes/" + id).json().get("started").asBoolean())
                .isTrue();
    }

    @Test
    @DisplayName("AC-09.5 with no upcoming class the schedule is empty and the studio's contact details are public")
    void should_answerAnEmptySchedule() {
        var answer = visit("/api/v1/classes");

        assertThat(titles(answer)).isEmpty();
        assertThat(answer.json().get("page").get("totalElements").asInt()).isZero();
        assertThat(visit("/api/v1/studio").json().get("phone").asString()).isNotBlank();
    }

    @Test
    @DisplayName("AC-09.7 the schedule, class details, unknown classes and unknown API paths say noindex")
    void should_sayNoindex() {
        var id = wheel();

        for (var path : List.of(
                "/api/v1/classes",
                "/api/v1/classes/" + id,
                "/api/v1/classes/" + UUID.randomUUID(),
                "/api/v1/classes/nope",
                "/api/v1/classes?size=1000",
                "/api/v1/no-such-thing")) {
            assertThat(visit(path).headers().get("X-Robots-Tag")).as(path).containsExactly("noindex");
        }
    }

    @Test
    @DisplayName("FR-02 a Full class shows its waitlist as open until the cut-off; a cancelled one stays listed")
    void should_showFullAndCancelled() {
        var full = wheel();
        seats(full, 8);
        var cancelled = pots();
        tx.executeWithoutResult(status -> classes.cancel(cancelled));

        var rows = visit("/api/v1/classes").json().get("content");
        assertThat(rows.get(0).get("availability").asString()).isEqualTo("FULL");
        assertThat(rows.get(0).get("seatsLeft").asInt()).isZero();
        assertThat(rows.get(0).get("waitlistOpen").asBoolean()).isTrue();
        assertThat(rows.get(1).get("status").asString()).isEqualTo("CANCELLED");
        assertThat(rows.get(1).get("availability").asString()).isEqualTo("CANCELLED");
        assertThat(rows.get(1).get("waitlistOpen").asBoolean()).isFalse();

        now("2027-01-12T16:29:59");
        assertThat(waitlistOpen(full)).isTrue();
        now("2027-01-12T16:30:00");
        assertThat(waitlistOpen(full)).isFalse();

        now("2027-01-04T10:00");
        tx.executeWithoutResult(status -> classes.closeWaitlist(full));
        assertThat(waitlistOpen(full)).isFalse();
    }

    private boolean waitlistOpen(UUID id) {
        return visit("/api/v1/classes/" + id).json().get("waitlistOpen").asBoolean();
    }

    @Test
    @DisplayName("FR-01 the schedule is paged in start order, with a bounded page size")
    void should_page() {
        pots();
        wheel();

        var second = visit("/api/v1/classes?page=1&size=1");

        assertThat(titles(second)).containsExactly(POTS);
        assertThat(second.json().get("page").get("totalPages").asInt()).isEqualTo(2);
        assertThat(visit("/api/v1/classes?size=101").status()).isEqualTo(400);
        assertThat(visit("/api/v1/classes?size=0").status()).isEqualTo(400);
        assertThat(visit("/api/v1/classes?page=-1").status()).isEqualTo(400);
        assertThat(visit("/api/v1/classes?page=2147483647&size=100").status()).isEqualTo(400);
        assertThat(titles(visit("/api/v1/classes?page=100000"))).isEmpty();
    }

    @Test
    @DisplayName("AC-10.1 details show the class, seats left, price and the cancel-by time of a booking made now")
    void should_showDetails() {
        var id = create(signedIn("mira@example.com"), input()).json().get("id").asString();
        seats(UUID.fromString(id), 5);

        var body = visit("/api/v1/classes/" + id).json();

        assertThat(body.get("title").asString()).isEqualTo(WHEEL);
        assertThat(body.get("description").asString()).startsWith("Center, open");
        assertThat(body.get("startLocal").asString()).isEqualTo("2027-01-12T18:30");
        assertThat(body.get("endAt").asString()).isEqualTo("2027-01-13T01:30:00Z");
        assertThat(body.get("teacherName").asString()).isEqualTo("Mira Chen");
        assertThat(body.get("seatsLeft").asInt()).isEqualTo(3);
        assertThat(body.get("priceUsd").asString()).isEqualTo("45.00");
        assertThat(body.get("cancelByIfBookedNow").asString()).isEqualTo("2027-01-11T23:30:00Z");
        assertThat(body.get("cancellableOnlineIfBookedNow").asBoolean()).isTrue();
        assertThat(body.get("started").asBoolean()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"2027-01-11T18:29:59, true", "2027-01-11T18:30:00, true", "2027-01-11T18:30:01, false"})
    @DisplayName("AC-10.1 a booking is cancellable online up to and including the cancel-by time")
    void should_saySoWhenTooLateToCancel(String when, boolean cancellable) {
        var id = wheel();
        now(when);

        assertThat(visit("/api/v1/classes/" + id)
                        .json()
                        .get("cancellableOnlineIfBookedNow")
                        .asBoolean())
                .isEqualTo(cancellable);
    }

    @Test
    @DisplayName("AC-10.2 a class without a price shows none")
    void should_haveNoPrice() {
        var id = pots();

        assertThat(visit("/api/v1/classes/" + id).json().get("priceUsd").isNull())
                .isTrue();
    }

    @ParameterizedTest
    @CsvSource({"0192f0a0-0000-7000-8000-00000000dead", "no-such-class", "123"})
    @DisplayName("AC-10.3 a class address that does not exist answers 404")
    void should_answerNotFound(String address) {
        var answer = visit("/api/v1/classes/" + address);

        assertThat(answer.status()).isEqualTo(404);
        assertThat(answer.json().get("type").asString()).endsWith("/not-found");
        assertThat(answer.body()).doesNotContain("Exception");
    }

    @Test
    @DisplayName("AC-04.3 a teacher of an upcoming class can't be deactivated")
    void should_refuseToDeactivateATeacherWithClasses() {
        accounts.active("owner@example.com", "Olu Adeyemi", Role.ADMIN);
        pots();
        var olu = signedIn("owner@example.com");

        var answer = olu.post("/api/v1/admin/staff-accounts/" + mira + "/deactivate", Map.of());

        assertThat(answer.status()).isEqualTo(422);
        assertThat(answer.json().get("type").asString()).endsWith("/teaches-upcoming-classes");
        assertThat(answer.json().get("detail").asString())
                .isEqualTo("Mira Chen teaches 1 upcoming class. Reassign or cancel it first.");
        assertThat(answer.json().get("upcomingClassCount").asInt()).isEqualTo(1);
        assertThat(accounts.statusOf(mira)).isEqualTo("ACTIVE");
    }

    @Test
    @DisplayName("AC-04.1 cancelled and past classes don't stop it, and past classes still show Mira Chen")
    void should_keepTheNameOnPastClasses() {
        accounts.active("owner@example.com", "Olu Adeyemi", Role.ADMIN);
        var past = wheel();
        var cancelled = pots();
        tx.executeWithoutResult(status -> classes.cancel(cancelled));
        now("2027-01-12T18:30");
        var olu = signedIn("owner@example.com");

        var answer = olu.post("/api/v1/admin/staff-accounts/" + mira + "/deactivate", Map.of());

        assertThat(answer.status()).isEqualTo(200);
        assertThat(visit("/api/v1/classes/" + past).json().get("teacherName").asString())
                .isEqualTo("Mira Chen");
    }

    private long statements(String uri) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        assertThat(visit(uri).status()).isEqualTo(200);
        return statistics.getPrepareStatementCount();
    }

    @Test
    @DisplayName("NFR-01 the schedule costs 3 statements whatever it holds, and a class costs 2")
    void should_notQueryPerRow() {
        var ids = new ArrayList<UUID>();
        for (int i = 0; i < 12; i++) {
            var teacher = accounts.active(TestAccounts.uniqueEmail("t" + i), "Teacher " + i, Role.TEACHER);
            var day = 10 + i;
            ids.add(tx.execute(status -> classes.scheduled(teacher, "Class " + day, "2027-01-" + day + "T10:00", 6)));
        }

        assertThat(statements("/api/v1/classes?size=2")).isEqualTo(3);
        assertThat(statements("/api/v1/classes?size=11")).isEqualTo(3);
        assertThat(statements("/api/v1/classes/" + ids.getFirst())).isEqualTo(2);
    }
}
