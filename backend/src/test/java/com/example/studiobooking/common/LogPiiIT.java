package com.example.studiobooking.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * NFR-16: logs hold no passwords, tokens, names, email addresses or phone numbers (ids only). Runs the sensitive
 * flows (invite, failed and locked sign-ins, link use, email sending, refused bodies, an unexpected error) with the
 * application, Spring web/security/mail and Hibernate loggers at DEBUG and searches everything that was logged, stack
 * traces included, for the fixture values.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class LogPiiIT {

    private static final String PASSWORD = "kiln-glaze-22xq";
    private static final String[] TALKATIVE = {
        "com.example.studiobooking",
        "org.springframework.security",
        "org.springframework.web",
        "org.springframework.mail",
        "org.hibernate"
    };

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    StaffAccountStore store;

    @Autowired
    Outbox outbox;

    @Autowired
    TestClasses classes;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    com.example.studiobooking.support.MutableClock clock;

    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private Level previous;

    @BeforeEach
    void capture() {
        accounts.reset();
        clock.reset();
        var root = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        previous = root.getLevel();
        // The application's own loggers and the framework parts that see request data, at their most talkative. The
        // loggers application.yaml pins stay pinned: that is what is under test.
        for (var name : TALKATIVE) {
            ((Logger) LoggerFactory.getLogger(name)).setLevel(Level.DEBUG);
        }
        logs.start();
        root.addAppender(logs);
    }

    @AfterEach
    void release() {
        var root = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        root.detachAppender(logs);
        root.setLevel(previous);
        for (var name : TALKATIVE) {
            ((Logger) LoggerFactory.getLogger(name)).setLevel(null);
        }
        logs.stop();
    }

    @Test
    @DisplayName("NFR-16 two invitations racing for one address: the loser gets 409 and the logs hold no name or email")
    void should_logNoPersonalDataWhenInvitationsRace() throws Exception {
        var adminEmail = TestAccounts.uniqueEmail("olu.adeyemi");
        accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        var email = TestAccounts.uniqueEmail("race.winner");
        var inserted = new CountDownLatch(1);
        var commit = new CountDownLatch(1);

        try (var pool = Executors.newFixedThreadPool(2)) {
            // The other invitation: inserted but not committed, so the request's "is it taken?" check can't see it.
            var other = pool.submit(() -> tx.executeWithoutResult(status -> {
                store.invite("Mira Chen", email, StaffRole.TEACHER);
                inserted.countDown();
                awaitQuietly(commit);
            }));
            assertThat(inserted.await(10, TimeUnit.SECONDS)).isTrue();
            var request = pool.submit(() -> admin.post(
                    "/api/v1/admin/staff-accounts", Map.of("name", "Mira Chen", "email", email, "role", "TEACHER")));
            await().atMost(Duration.ofSeconds(2))
                    .pollInterval(Duration.ofMillis(20))
                    .until(this::anInsertIsWaiting);
            commit.countDown();
            other.get();

            assertThat(request.get().status()).isEqualTo(409);
        }

        assertThat(everythingLogged()).doesNotContain(email, "Mira Chen");
    }

    private boolean anInsertIsWaiting() {
        return tx.execute(status -> jdbc.sql("""
                        select count(*) from pg_stat_activity
                        where wait_event_type = 'Lock' and query like 'insert into accounts%'""").query(Long.class).single() > 0);
    }

    private static void awaitQuietly(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Everything captured so far; a marker logged now must be in it, so that "not there" means something. */
    private String everythingLogged() {
        var marker = "log-capture-marker-" + System.nanoTime();
        LoggerFactory.getLogger(LogPiiIT.class).info(marker);
        var text = new StringBuilder();
        for (var event : logs.list) {
            if (event.getLoggerName().startsWith("org.springframework.web.client")
                    || event.getLoggerName().startsWith("org.springframework.test")) {
                continue; // the test's own HTTP client, not the application
            }
            text.append(event.getFormattedMessage()).append('\n');
            event.getMDCPropertyMap().values().forEach(v -> text.append(v).append('\n'));
            if (event.getThrowableProxy() != null) {
                text.append(ThrowableProxyUtil.asString(event.getThrowableProxy()))
                        .append('\n');
            }
        }
        assertThat(text.toString()).as("the marker was captured").contains(marker);
        return text.toString();
    }

    @Test
    @DisplayName(
            "NFR-16 invite, sign-in failures, lock-out, link use and email sending log no email, name, password or token")
    void should_logNoPersonalData() {
        var adminEmail = TestAccounts.uniqueEmail("olu.adeyemi");
        accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var staffEmail = TestAccounts.uniqueEmail("mira.chen");
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        admin.post("/api/v1/admin/staff-accounts", Map.of("name", "Mira Chen", "email", staffEmail, "role", "TEACHER"));
        admin.post("/api/v1/admin/staff-accounts", Map.of("name", "Mira Chen", "email", staffEmail, "role", "TEACHER"));
        var token = outbox.latestToken(staffEmail);
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", "password1234567"));
        visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", PASSWORD));
        for (int i = 0; i < 6; i++) {
            new ApiSession(client).login(staffEmail, "wrong password " + i);
        }
        new ApiSession(client).login(staffEmail, PASSWORD);
        new ApiSession(client).login("ghost.visitor@example.com", "ghost password");
        new ApiSession(client).fetchCsrf().post("/api/v1/auth/login", Map.of("email", "bad", "extra", "x"));
        admin.get("/api/v1/admin/staff-accounts?sort=" + "nope");

        var logged = everythingLogged();

        assertThat(logs.list).as("the flows logged something").isNotEmpty();
        for (var secret : new String[] {
            adminEmail,
            staffEmail,
            "Mira Chen",
            "Olu Adeyemi",
            PASSWORD,
            "password1234567",
            "wrong password",
            "ghost.visitor",
            "ghost password",
            token,
            TestAccounts.PASSWORD
        }) {
            assertThat(logged).as("log text must not contain %s", secret).doesNotContain(secret);
        }
    }

    @Test
    @DisplayName("NFR-16 sign-up, link check, password, resend, limit and take-over log events, no personal data")
    void should_logNoPersonalDataInCustomerFlows() {
        var email = TestAccounts.uniqueEmail("eve.novak");
        var form = Map.of("name", "Eve Novak", "email", email, "phone", "212 555 0188", "adultConfirmed", true);
        var visitor = new ApiSession(client).fetchCsrf();
        visitor.post("/api/v1/auth/sign-up", form);
        visitor.post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", "eve.novak@bad"));
        var first = outbox.latestToken(email);
        visitor.post("/api/v1/auth/email-confirmations/resend", Map.of("token", first));
        var second = outbox.latestToken(email);
        visitor.post("/api/v1/auth/link-checks", Map.of("token", second));
        for (int i = 0; i < 5; i++) {
            visitor.post("/api/v1/auth/sign-up", form);
        }
        var third = outbox.latestToken(email);
        new ApiSession(client).login(email, PASSWORD);
        visitor.post("/api/v1/auth/password-sets", Map.of("token", third, "newPassword", PASSWORD));
        var taken = TestAccounts.uniqueEmail("taken.over");
        visitor.post("/api/v1/auth/sign-up", Map.of("name", "Eve Novak", "email", taken, "adultConfirmed", true));
        var adminEmail = TestAccounts.uniqueEmail("olu.adeyemi");
        accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        admin.post("/api/v1/admin/staff-accounts", Map.of("name", "Mira Chen", "email", taken, "role", "TEACHER"));

        var logged = everythingLogged();

        assertThat(logged)
                .contains("event=sign-up outcome=success account=")
                .contains("event=confirmation-email outcome=over-limit")
                .contains("event=password-set-by-sign-up-link outcome=success account=")
                .contains("event=unconfirmed-account-removed outcome=success account=");
        for (var secret : new String[] {
            email, taken, adminEmail, "eve.novak", "Eve Novak", "212 555 0188", PASSWORD, first, second, third
        }) {
            assertThat(logged).as("log text must not contain %s", secret).doesNotContain(secret);
        }
    }

    @Test
    @DisplayName(
            "NFR-16 reset requests, a reset, a role change and a deactivation log no email, name, password or token")
    void should_logNoPersonalDataInResetAndStaffChanges() {
        var adminEmail = TestAccounts.uniqueEmail("olu.adeyemi");
        accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        var staffEmail = TestAccounts.uniqueEmail("mira.chen");
        var id = accounts.active(staffEmail, "Mira Chen", Role.TEACHER);
        var visitor = new ApiSession(client).fetchCsrf();

        // Together: the racing requests for one account are the ones that could trip a constraint or a lock.
        try (var pool = Executors.newFixedThreadPool(4)) {
            for (int i = 0; i < 4; i++) {
                var session = new ApiSession(client).fetchCsrf();
                pool.submit(() -> session.post("/api/v1/auth/password-resets", Map.of("email", staffEmail)));
            }
        }
        visitor.post("/api/v1/auth/password-resets", Map.of("email", "ghost.visitor@example.com"));
        visitor.post("/api/v1/auth/password-resets", Map.of("email", "ghost.visitor@"));
        await().atMost(Duration.ofSeconds(5))
                .until(() -> outbox.rowsTo(staffEmail).size() == 4);
        var token = outbox.latestToken(staffEmail);
        visitor.post("/api/v1/auth/password-sets", Map.of("token", token, "newPassword", PASSWORD));
        var base = "/api/v1/admin/staff-accounts/" + id;
        var etag = admin.get(base).headers().getFirst("ETag");
        admin.exchange("PUT", base + "/role", Map.of("role", "ADMIN"), Map.of("If-Match", etag));
        admin.exchange("POST", base + "/deactivate", null);

        var logged = everythingLogged();

        for (var secret :
                new String[] {adminEmail, staffEmail, "Mira Chen", "Olu Adeyemi", PASSWORD, "ghost.visitor", token}) {
            assertThat(logged).as("log text must not contain %s", secret).doesNotContain(secret);
        }
    }

    /**
     * Every value sent carries "zyx". No page has a search by name or address, so the query strings are made up: a
     * log must not hold them whatever an endpoint does with them.
     */
    @Test
    @DisplayName("NFR-16 refused bodies, a booking and query strings leave none of their values in the logs")
    void should_logNoValueFromRefusedBodiesOrQueryStrings() {
        var adminEmail = TestAccounts.uniqueEmail("olu.adeyemi");
        accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var admin = new ApiSession(client);
        admin.login(adminEmail, TestAccounts.PASSWORD);
        var customerEmail = TestAccounts.uniqueEmail("eve.novak");
        accounts.customer(customerEmail, "Eve Novak", true);
        var customer = new ApiSession(client);
        customer.login(customerEmail, TestAccounts.PASSWORD);
        var visitor = new ApiSession(client).fetchCsrf();
        var longText = "zyx-long" + "p".repeat(300);

        refused(
                visitor,
                "/api/v1/auth/sign-up",
                "{\"name\":\"zyx-name\",\"email\":\"zyx-mail@bad\",\"phone\":\"zyx-phone\",\"adultConfirmed\":true}",
                "{\"name\":\"zyx-name\",\"email\":zyxtoken}",
                "{\"name\":{\"zyx-nested\":1},\"email\":\"zyx-mail@example.com\",\"adultConfirmed\":true}",
                "{\"name\":\"zyx-name\",\"adultConfirmed\":\"zyx-adult\"}",
                "{\"name\":\"zyx-name\",\"zyx-property\":\"zyx-value\"}");
        refused(
                admin,
                "/api/v1/admin/staff-accounts",
                "{\"name\":\"zyx-name\",\"email\":\"zyx-mail@bad\",\"role\":\"TEACHER\"}",
                "{\"name\":\"zyx-name\",\"email\":\"zyx-mail@example.com\",\"role\":\"zyx-role\"}",
                "{\"name\":\"zyx-name\",\"email\":zyxtoken}",
                "{\"name\":\"zyx-name\",\"zyx-property\":\"zyx-value\"}");
        refused(
                visitor,
                "/api/v1/auth/login",
                "{\"email\":\"zyx-mail@example.com\",\"password\":\"" + longText + "\"}",
                "{\"email\":\"zyx-mail@example.com\",\"password\":zyxtoken}",
                "{\"email\":{\"zyx-nested\":1},\"password\":\"zyx-typed\"}",
                "{\"email\":\"zyx-mail@example.com\",\"password\":\"x\",\"zyx-property\":\"zyx-value\"}");
        refused(
                visitor,
                "/api/v1/auth/password-sets",
                "{\"token\":\"zyx-link\",\"newPassword\":\"" + longText + "\"}",
                "{\"token\":\"zyx-link\",\"newPassword\":\"zyx-short\"}",
                "{\"token\":\"zyx-link\",\"newPassword\":zyxtoken}",
                "{\"token\":{\"zyx-nested\":1},\"newPassword\":\"zyx-password-long\"}",
                "{\"token\":\"zyx-link\",\"zyx-property\":\"zyx-value\"}");
        refused(
                customer,
                "/api/v1/me/bookings",
                "{\"classId\":\"zyx-class\"}",
                "{\"classId\":zyxtoken}",
                "{\"classId\":\"zyx-class\",\"zyx-property\":\"zyx-value\"}");
        refused(
                customer,
                "/api/v1/me/waitlist-entries",
                "{\"classId\":\"zyx-class\"}",
                "{\"classId\":zyxtoken}",
                "{\"classId\":\"zyx-class\",\"zyx-property\":\"zyx-value\"}");
        for (var uri : new String[] {"/api/v1/auth/link-checks", "/api/v1/auth/email-confirmations/resend"}) {
            refused(
                    visitor,
                    uri,
                    "{\"token\":\"" + longText + "\"}",
                    "{\"token\":zyxtoken}",
                    "{\"token\":{\"zyx-nested\":1}}",
                    "{\"token\":\"zyx-link\",\"zyx-property\":\"zyx-value\"}");
        }
        refused(
                visitor,
                "/api/v1/auth/password-resets",
                "{\"email\":\"zyx-mail@\"}",
                "{\"email\":zyxtoken}",
                "{\"email\":{\"zyx-nested\":1}}",
                "{\"email\":\"zyx-mail@example.com\",\"zyx-property\":\"zyx-value\"}");
        assertThat(admin.get("/api/v1/admin/staff-accounts?status=zyxfilter").status())
                .isEqualTo(400);
        assertThat(admin.get("/api/v1/admin/staff-accounts?q=zyxsearch").status())
                .isEqualTo(200);
        assertThat(new ApiSession(client)
                        .post("/api/v1/auth/sign-up?q=zyxforged", Map.of())
                        .status())
                .isEqualTo(403);
        var teacher = accounts.active(TestAccounts.uniqueEmail("mira.chen"), "Mira Chen", Role.TEACHER);
        var classId = classes.scheduled(teacher, "Wheel throwing", "2027-03-06T10:00:00", 8);
        assertThat(customer.post("/api/v1/me/bookings", Map.of("classId", classId))
                        .status())
                .isEqualTo(201);

        assertThat(everythingLogged())
                .doesNotContain("zyx", adminEmail, customerEmail, "Olu Adeyemi", "Eve Novak", "Mira Chen")
                .doesNotContain(TestAccounts.PASSWORD);
    }

    private void refused(ApiSession session, String uri, String... bodies) {
        for (var body : bodies) {
            assertThat(session.post(uri, body).status()).as("%s %s", uri, body).isEqualTo(400);
        }
    }
}
