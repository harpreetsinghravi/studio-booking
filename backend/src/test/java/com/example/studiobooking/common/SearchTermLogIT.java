package com.example.studiobooking.common;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/**
 * NFR-16, for staff finding and booking a customer. A search term is a part of somebody's name or address, and it arrives in the query string, which the web and
 * security frameworks write at DEBUG. With their packages at DEBUG, nothing the application logs may hold it.
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class SearchTermLogIT {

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

    @Test
    @DisplayName("NFR-16 a customer search, found, refused and by an outsider, leaves its term in no log line")
    void should_notLogTheSearchTerm() {
        var email = TestAccounts.uniqueEmail("teacher");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var teacher = new ApiSession(client);
        teacher.login(email, TestAccounts.PASSWORD);
        var visitor = new ApiSession(client).fetchCsrf();
        var customer = accounts.customer(TestAccounts.uniqueEmail("quillon"), "Quillon Vex", true);
        var bookings = "/api/v1/staff/classes/"
                + classes.scheduled(
                        accounts.active(TestAccounts.uniqueEmail("jo"), "Jo Park", Role.TEACHER),
                        "Pinch pots",
                        "2099-01-16T10:00",
                        4)
                + "/bookings";
        var body = Map.of("customerId", customer.toString());
        var logs = new ListAppender<ILoggingEvent>();
        var root = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        TALKATIVE.forEach(name -> ((Logger) LoggerFactory.getLogger(name)).setLevel(Level.DEBUG));
        logs.start();
        root.addAppender(logs);
        try {
            assertThat(teacher.get("/api/v1/staff/customers?q=zyxwvut").status())
                    .isEqualTo(200);
            assertThat(teacher.get("/api/v1/staff/customers?q=qj").status()).isEqualTo(400);
            assertThat(visitor.get("/api/v1/staff/customers?q=zyxwvut").status())
                    .isEqualTo(401);
        } finally {
            root.detachAppender(logs);
            TALKATIVE.forEach(name -> ((Logger) LoggerFactory.getLogger(name)).setLevel(null));
        }

        assertThat(logs.list).isNotEmpty();
        assertThat(logs.list)
                .filteredOn(event -> !event.getLoggerName().startsWith("org.springframework.web.client")
                        && !event.getLoggerName().startsWith("org.springframework.test"))
                .extracting(event -> event.getLoggerName() + " " + event.getFormattedMessage()
                        + event.getMDCPropertyMap().values())
                .noneMatch(line -> line.contains("zyxwvut")
                        || line.contains("q=qj")
                        || line.contains("Quillon")
                        || line.contains("quillon-"));
    }
}
