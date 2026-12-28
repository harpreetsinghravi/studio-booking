package com.example.studiobooking.common;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.io.IOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/**
 * NFR-16, for staff finding and booking a customer. A search term is a part of somebody's name or address, and it
 * arrives in the query string; the found name and address leave in the search, booking and waitlist answers and in the
 * "already booked" and "already on the waitlist" refusals. With the application, web, security, JDBC and Hibernate
 * packages at DEBUG, no log line (message, thrown exception or MDC) may hold the term, the name or the address.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class SearchTermLogIT {

    private static final String MARKER = "log-capture-marker";

    private static final List<String> TALKATIVE = List.of(
            "com.example.studiobooking",
            "org.springframework.security",
            "org.springframework.web",
            "org.springframework.jdbc",
            "org.hibernate");

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @LocalServerPort
    int port;

    @Test
    @DisplayName("NFR-16 a search (found, empty, too short, by an outsider) and a booking and a waitlist join for the"
            + " found customer, each made twice, put no term, name or address in the log")
    void should_notLogTheSearchTermNameOrAddress() {
        var email = TestAccounts.uniqueEmail("teacher");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var teacher = new ApiSession(client);
        teacher.login(email, TestAccounts.PASSWORD);
        var visitor = new ApiSession(client).fetchCsrf();
        var address = TestAccounts.uniqueEmail("quillon");
        var customer = accounts.customer(address, "Quillon Vex", true);
        var jo = accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER);
        var open = classes.scheduled(jo, "Pinch pots", "2099-01-16T10:00", 4);
        var full = classes.scheduled(jo, "Wheel basics", "2099-01-17T10:00", 1);
        classes.book(full, 1);
        var bookings = "/api/v1/staff/classes/" + open + "/bookings";
        var waitlist = "/api/v1/staff/classes/" + full + "/waitlist-entries";
        var body = Map.of("customerId", customer.toString());
        var logs = new ListAppender<ILoggingEvent>();
        capture(logs);
        try {
            var found = teacher.get("/api/v1/staff/customers?q=Quillon");
            assertThat(found.status()).isEqualTo(200);
            // Other tests of this context may have left a customer of the same name: ours is among them.
            assertThat(found.json().get("content"))
                    .isNotEmpty()
                    .anyMatch(row -> row.get("email").asString().equals(address));
            assertThat(teacher.post(bookings, body).status()).isEqualTo(201);
            assertThat(teacher.post(bookings, body).status()).isEqualTo(409);
            assertThat(teacher.post(waitlist, body).status()).isEqualTo(201);
            assertThat(teacher.post(waitlist, body).status()).isEqualTo(409);
            assertThat(teacher.get("/api/v1/staff/customers?q=zyxwvut").status())
                    .isEqualTo(200);
            assertThat(teacher.get("/api/v1/staff/customers?q=qj").status()).isEqualTo(400);
            assertThat(visitor.get("/api/v1/staff/customers?q=zyxwvut").status())
                    .isEqualTo(401);
        } finally {
            release(logs);
        }

        assertNowhere(logs, "zyxwvut", "q=qj", "quillon");
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"Quillon%ZZ", "Quillon%2", "Quillon%C3%28"})
    @DisplayName("NFR-16 a query that can't be decoded answers 400 bad-request, signed in or not, on any method, and"
            + " puts nothing of it in the log")
    void should_refuseAnUndecodableQuery(String term) throws Exception {
        var email = TestAccounts.uniqueEmail("teacher");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var teacher = new ApiSession(client);
        teacher.login(email, TestAccounts.PASSWORD);
        var signedIn = "SESSION=" + teacher.cookie("SESSION") + "; XSRF-TOKEN=" + teacher.cookie("XSRF-TOKEN");
        var logs = new ListAppender<ILoggingEvent>();
        var answers = new ArrayList<String>();
        capture(logs);
        try {
            answers.add(raw("GET", "/api/v1/staff/customers?q=" + term, signedIn, null, ""));
            answers.add(raw("GET", "/api/v1/staff/customers?q=" + term, null, null, ""));
            answers.add(raw("GET", "/api/v1/classes?page=" + term, null, null, ""));
            // No CSRF header: the CSRF filter reads the parameters.
            answers.add(raw("POST", "/api/v1/auth/login?" + term + "=1", null, "application/json", "{}"));
            answers.add(raw("DELETE", "/api/v1/staff/classes/x?q=" + term, signedIn, null, ""));
        } finally {
            release(logs);
        }

        assertThat(answers).allSatisfy(SearchTermLogIT::assertBadRequest);
        assertNowhere(logs, "quillon");
    }

    @Test
    @DisplayName("NFR-16 a query with a character that no URL may hold is refused by Tomcat, which logs nothing of it")
    void should_notLogAnInvalidRequestTarget() throws Exception {
        var logs = new ListAppender<ILoggingEvent>();
        String answer;
        capture(logs);
        try {
            answer = raw("GET", "/api/v1/staff/customers?q=Quillon{", null, null, "");
        } finally {
            release(logs);
        }

        // Tomcat's own answer: the request never reaches the application.
        assertThat(answer).startsWith("HTTP/1.1 400").doesNotContain("Quillon");
        assertNowhere(logs, "quillon");
    }

    @Test
    @DisplayName("NFR-16 a form body that can't be decoded is refused and puts nothing of it in the log")
    void should_refuseAnUndecodableFormBody() throws Exception {
        var form = "application/x-www-form-urlencoded";
        var logs = new ListAppender<ILoggingEvent>();
        var answers = new ArrayList<String>();
        capture(logs);
        try {
            answers.add(raw("POST", "/api/v1/auth/login", null, form, "email=Quillon%ZZ"));
            for (var method : List.of("PUT", "PATCH", "DELETE")) {
                answers.add(raw(method, "/api/v1/auth/login", null, form, "email=Quillon%ZZ"));
            }
            answers.add(raw(
                    "POST",
                    "/api/v1/auth/login",
                    null,
                    "multipart/form-data; boundary=b",
                    "--b\r\nContent-Disposition: form-data; name=\"Quillon\r\n"));
        } finally {
            release(logs);
        }

        // A POST body is read by the CSRF check (400); nobody reads another method's form body, so CSRF refuses it.
        assertBadRequest(answers.getFirst());
        assertThat(answers.subList(1, answers.size()))
                .allSatisfy(answer -> assertThat(answer).startsWith("HTTP/1.1 403"));
        assertNowhere(logs, "quillon");
    }

    private static void assertBadRequest(String answer) {
        assertThat(answer)
                .startsWith("HTTP/1.1 400")
                .contains("application/problem+json", "/bad-request\"", "correlationId", "Cache-Control: no-cache")
                .doesNotContain("Quillon");
    }

    /** A request as typed: no client library would send a percent sign that starts no escape. */
    private String raw(String method, String target, String cookies, String contentType, String body)
            throws IOException {
        var bytes = body.getBytes(StandardCharsets.UTF_8);
        var head = new StringBuilder(method + " " + target + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n");
        if (cookies != null) {
            head.append("Cookie: ").append(cookies).append("\r\n");
        }
        if (contentType != null) {
            head.append("Content-Type: ").append(contentType).append("\r\n");
            head.append("Content-Length: ").append(bytes.length).append("\r\n");
        }
        try (var socket = new Socket("localhost", port)) {
            socket.setSoTimeout(10_000);
            var out = socket.getOutputStream();
            out.write(head.append("\r\n").toString().getBytes(StandardCharsets.US_ASCII));
            out.write(bytes);
            out.flush();
            return new String(socket.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static void capture(ListAppender<ILoggingEvent> logs) {
        TALKATIVE.forEach(name -> ((Logger) LoggerFactory.getLogger(name)).setLevel(Level.DEBUG));
        logs.start();
        ((Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME)).addAppender(logs);
    }

    private static void release(ListAppender<ILoggingEvent> logs) {
        // The last line of the capture: it proves that the capture was on, so that "nowhere" means something.
        LoggerFactory.getLogger(SearchTermLogIT.class).info(MARKER);
        ((Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME)).detachAppender(logs);
        TALKATIVE.forEach(name -> ((Logger) LoggerFactory.getLogger(name)).setLevel(null));
    }

    /** Message, stack trace and MDC of everything but the test's own client. */
    private static void assertNowhere(ListAppender<ILoggingEvent> logs, String... values) {
        assertThat(logs.list)
                .as("the marker was captured")
                .anyMatch(event -> event.getFormattedMessage().equals(MARKER));
        assertThat(logs.list)
                .filteredOn(event -> !event.getLoggerName().startsWith("org.springframework.web.client")
                        && !event.getLoggerName().startsWith("org.springframework.test"))
                .extracting(event -> (event.getLoggerName() + " " + event.getFormattedMessage()
                                + event.getMDCPropertyMap().values()
                                + (event.getThrowableProxy() == null
                                        ? ""
                                        : ThrowableProxyUtil.asString(event.getThrowableProxy())))
                        .toLowerCase(Locale.ROOT))
                // "quillon" is in the term, the name and the address alike.
                .noneMatch(line -> Stream.of(values).anyMatch(line::contains));
    }
}
