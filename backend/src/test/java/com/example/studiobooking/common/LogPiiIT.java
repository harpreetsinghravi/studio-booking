package com.example.studiobooking.common;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * NFR-16: logs hold no passwords, tokens, names, email addresses or phone numbers (ids only). Runs the sensitive
 * flows (invite, failed and locked sign-ins, link use, email sending, an unexpected error) with the application and
 * Spring web/security loggers at DEBUG and searches everything that was logged, stack traces included, for the fixture values.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class LogPiiIT {

    private static final String PASSWORD = "kiln-glaze-22xq";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    StaffAccountStore store;

    @Autowired
    Outbox outbox;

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
        // The application's own loggers and the framework parts that see request data, at their most talkative.
        // Hibernate's entity dump (org.hibernate.orm.core DEBUG, which prints every column) stays at its default.
        for (var name : new String[] {
            "com.example.studiobooking",
            "org.springframework.security",
            "org.springframework.web",
            "org.springframework.mail"
        }) {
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
        for (var name : new String[] {
            "com.example.studiobooking",
            "org.springframework.security",
            "org.springframework.web",
            "org.springframework.mail"
        }) {
            ((Logger) LoggerFactory.getLogger(name)).setLevel(null);
        }
        logs.stop();
    }

    private String everythingLogged() {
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
}
