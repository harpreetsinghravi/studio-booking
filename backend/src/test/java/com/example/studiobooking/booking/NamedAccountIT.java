package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import com.example.studiobooking.support.TestPrincipals;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/** ADR-009 through the whole application: a change to one's own data names the account it is meant for. */
@IntegrationTest
class NamedAccountIT {

    private static final String HEADER = "X-Account-Id";
    private static final String DIFFERENT = "different-account";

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
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID pots;
    private UUID full;

    @BeforeEach
    void setUp() {
        accounts.reset();
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T10:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 6);
        full = tx.execute(status -> classes.aClassWithBookings(mira, "Glazing", "2027-01-16T10:00", 2, 2));
    }

    /** One of the four operations, ready to succeed for Ana once it names her. */
    private record Change(String path, String body) {}

    private List<Change> changesOfAna() {
        var booking = app.book(ana, classes.scheduled(mira, "Throwing", "2027-01-17T10:00", 6))
                .json()
                .get("id")
                .asString();
        var glazing = tx.execute(status -> classes.aClassWithBookings(mira, "Raku", "2027-01-18T10:00", 1, 1));
        var entry = app.join(ana, glazing).json().get("id").asString();
        return List.of(
                new Change("/api/v1/me/bookings", classBody(pots)),
                new Change("/api/v1/me/bookings/" + booking + "/cancel", null),
                new Change("/api/v1/me/waitlist-entries", classBody(full)),
                new Change("/api/v1/me/waitlist-entries/" + entry + "/leave", null));
    }

    private static String classBody(Object classId) {
        return "{\"classId\":\"" + classId + "\"}";
    }

    private MockHttpServletRequestBuilder as(UUID session, Role role, Change change) {
        var builder = request(HttpMethod.POST, change.path())
                .with(TestPrincipals.signedInAt(session, role, clock.instant()))
                .with(csrf());
        return change.body() == null
                ? builder
                : builder.contentType(MediaType.APPLICATION_JSON).content(change.body());
    }

    private String stored() {
        return tx.execute(status -> jdbc.sql("""
                        select concat_ws(' | ',
                          (select string_agg(concat_ws(',', id, status, updated_at), ';' order by id) from bookings),
                          (select string_agg(concat_ws(',', id, status, updated_at), ';' order by id)
                             from waitlist_entries),
                          (select string_agg(concat_ws(',', id, last_booking_at), ';' order by id) from accounts),
                          (select count(*) from email_outbox))""").query(String.class).single());
    }

    private static String withoutCorrelation(BookingFixture.Answer answer) {
        return answer.body().replaceAll("\"correlationId\":\"[^\"]*\"", "");
    }

    @Test
    @DisplayName("AC-18.8 another customer, staff and an unknown id get the same 409 and change nothing")
    void should_refuseAnotherAccount() {
        var changes = changesOfAna();
        var before = stored();

        for (var change : changes) {
            var bodies = new ArrayList<String>();
            for (var named : new UUID[] {ben, mira, UUID.randomUUID()}) {
                var answer = app.send(as(ana, Role.CUSTOMER, change).header(HEADER, named));

                assertThat(answer.status()).as(change.path()).isEqualTo(409);
                assertThat(answer.type()).isEqualTo(DIFFERENT);
                assertThat(answer.json().get("detail").asString())
                        .isEqualTo("A different account is signed in, so nothing was changed.");
                assertThat(answer.json().has("existingId")).isFalse();
                assertThat(answer.body()).doesNotContain(named.toString(), ana.toString(), "Ben", "Mira");
                bodies.add(withoutCorrelation(answer));
            }
            assertThat(bodies.stream().distinct()).hasSize(1);
        }
        assertThat(stored()).isEqualTo(before);
        for (var change : changes) {
            var answer = app.send(
                    as(ana, Role.CUSTOMER, change).header(HEADER, ana.toString().toUpperCase()));
            assertThat(answer.status()).as(answer.body()).isIn(200, 201);
        }
    }

    @Test
    @DisplayName("ADR-009 a missing, malformed or doubled header is 400 and changes nothing")
    void should_refuseAnUnreadableHeader() {
        var changes = changesOfAna();
        var before = stored();

        for (var change : changes) {
            var requests = new ArrayList<MockHttpServletRequestBuilder>();
            requests.add(as(ana, Role.CUSTOMER, change));
            for (var odd : new String[] {"", "ana", "1-1-1-1-1", ana + " " + ana, ana + "," + ana}) {
                requests.add(as(ana, Role.CUSTOMER, change).header(HEADER, odd));
            }
            requests.add(as(ana, Role.CUSTOMER, change).header(HEADER, ana, ana));
            for (var each : requests) {
                var answer = app.send(each);
                assertThat(answer.status()).as(change.path()).isEqualTo(400);
                assertThat(answer.type()).isEqualTo("bad-request");
            }
        }
        assertThat(stored()).isEqualTo(before);
    }

    @Test
    @DisplayName("ADR-009 401 and 403 come before the header, everything else after it")
    void should_keepTheOrder() {
        var book = new Change("/api/v1/me/bookings", classBody(pots));
        var visitor = app.send(request(HttpMethod.POST, book.path())
                .with(csrf())
                .header(HEADER, ben)
                .contentType(MediaType.APPLICATION_JSON)
                .content(book.body()));
        var staff = app.send(as(mira, Role.TEACHER, book).header(HEADER, ben));
        var noToken = app.send(request(HttpMethod.POST, book.path())
                .with(TestPrincipals.signedInAt(ana, Role.CUSTOMER, clock.instant()))
                .header(HEADER, ben));

        assertThat(visitor.status()).isEqualTo(401);
        assertThat(staff.type()).isEqualTo("forbidden");
        assertThat(noToken.type()).isEqualTo("csrf-token");

        var bens = app.book(ben, pots).json().get("id").asString();
        var cancelBens = new Change("/api/v1/me/bookings/" + bens + "/cancel", null);
        assertThat(app.send(as(ana, Role.CUSTOMER, cancelBens).header(HEADER, ben))
                        .type())
                .isEqualTo(DIFFERENT);
        assertThat(app.send(as(ana, Role.CUSTOMER, cancelBens).header(HEADER, ana))
                        .status())
                .isEqualTo(404);
        for (var change : new Change[] {
            new Change("/api/v1/me/bookings", "{\"classId\":\"pots\"}"),
            new Change("/api/v1/me/bookings", "not json"),
            new Change("/api/v1/me/waitlist-entries", "{}"),
            new Change("/api/v1/me/bookings/pots/cancel", null),
            new Change("/api/v1/me/waitlist-entries/pots/leave", null)
        }) {
            assertThat(app.send(as(ana, Role.CUSTOMER, change).header(HEADER, ben))
                            .type())
                    .as(change.path())
                    .isEqualTo(DIFFERENT);
        }
    }

    @Test
    @DisplayName("AC-18.8 a customer in the body is still 400, and naming Ben in Ana's session books nothing for him")
    void should_neverChooseTheCustomer() {
        var naming = app.book(ana, "{\"classId\":\"" + pots + "\",\"customerId\":\"" + ben + "\"}");
        var headed = app.send(as(ana, Role.CUSTOMER, new Change("/api/v1/me/bookings", classBody(pots)))
                .header(HEADER, ben));

        assertThat(naming.status()).isEqualTo(400);
        assertThat(headed.status()).isEqualTo(409);
        assertThat(app.bookingsOf(ben)).isZero();
        assertThat(app.bookingsOf(ana)).isZero();
    }

    @Test
    @DisplayName("ADR-009 reading needs no header")
    void should_readWithoutIt() {
        assertThat(app.items(ana, "scope=UPCOMING").status()).isEqualTo(200);
        assertThat(app.state(ana, pots).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("ADR-009 no other spelling of a path reaches a change without the header")
    void should_requireItHoweverThePathIsWritten() {
        var changes = changesOfAna();
        var before = stored();

        for (var change : changes) {
            var path = change.path();
            for (var spelled : new String[] {
                path + "/",
                path + ";a=b",
                path.replace("/me/", "/%6De/"),
                path.replace("/me/", "/m%65/"),
                path.replace("/me/", "/me%2F"),
                path.replace("/me/", "/me;a=b/"),
                path.replace("/me/", "//me/"),
                path.replace("/me/", "/./me/"),
                path.replace("/me/", "/x/../me/"),
                path.replace("/me/", "/ME/")
            }) {
                var builder = request(HttpMethod.POST, URI.create(spelled))
                        .with(TestPrincipals.signedInAt(ana, Role.CUSTOMER, clock.instant()))
                        .with(csrf());
                if (change.body() != null) {
                    builder.contentType(MediaType.APPLICATION_JSON).content(change.body());
                }
                assertThat(statusOf(builder)).as(spelled).isBetween(400, 499);
            }
        }
        assertThat(stored()).isEqualTo(before);
    }

    /** The firewall's own refusals have no problem body, so only the status is read. */
    private int statusOf(MockHttpServletRequestBuilder builder) {
        try {
            return mvc.perform(builder).andReturn().getResponse().getStatus();
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }

    @Test
    @DisplayName("ADR-009 none forgotten: every change under /me refuses a request without the header")
    void should_requireItOnEveryChange() {
        var reading = Set.of(RequestMethod.GET, RequestMethod.HEAD, RequestMethod.OPTIONS);
        var found = new ArrayList<String>();
        for (var mapping : mappings.getHandlerMethods().keySet()) {
            for (var pattern : mapping.getPathPatternsCondition().getPatternValues()) {
                if (!pattern.equals("/api/v1/me") && !pattern.startsWith("/api/v1/me/")) {
                    continue;
                }
                // A mapping with no method answers every one of them, and the loop below would pass it by.
                assertThat(mapping.getMethodsCondition().getMethods())
                        .as(pattern)
                        .isNotEmpty();
                for (var method : mapping.getMethodsCondition().getMethods()) {
                    if (reading.contains(method)) {
                        continue;
                    }
                    var path = pattern.replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
                    var answer = app.send(request(HttpMethod.valueOf(method.name()), path)
                            .with(TestPrincipals.signedInAt(ana, Role.CUSTOMER, clock.instant()))
                            .with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{}"));
                    assertThat(answer.status()).as("%s %s", method, pattern).isEqualTo(400);
                    assertThat(answer.type()).as("%s %s", method, pattern).isEqualTo("bad-request");
                    found.add(method + " " + pattern);
                }
            }
        }
        assertThat(found).hasSizeGreaterThanOrEqualTo(4);
    }
}
