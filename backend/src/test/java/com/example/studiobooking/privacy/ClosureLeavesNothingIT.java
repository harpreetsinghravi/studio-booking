package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.bookFor;
import static com.example.studiobooking.privacy.PrivacyWorld.close;
import static com.example.studiobooking.privacy.PrivacyWorld.join;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.PersonalData;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * NFR-17, FR-84: after closing, nothing in the database, the closure log or the application log names the person. The
 * database is searched column by column without a list of columns, so one added later is searched too. Kept on
 * purpose: the account's id in account_closures and in the closure log (30 days, so that a restore can't bring the
 * account back) and in the security log (30 days, ids only, NFR-16); the address and name on the account-closed email
 * and on other still-true emails only until they are sent.
 */
@HttpIntegrationTest
@TestPropertySource(properties = {"app.login.ip-limit=100000", "app.closure-log.dir=target/closure-log-nothing"})
class ClosureLeavesNothingIT {

    private static final Path LOG = Path.of("target/closure-log-nothing/closures.jsonl");
    private static final String NAME = "Ysolde Quarrington";
    private static final String NEW_NAME = "Ysolde Vantongeren";
    private static final String PHONE = "212 555 0163";
    private static final String NEW_PHONE = "212 555 0164";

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
    ApplicationContext context;

    @MockitoBean
    JavaMailSender mail;

    private PrivacyWorld world;
    private PersonalData stored;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() throws IOException {
        Files.deleteIfExists(LOG);
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
        stored = new PersonalData(jdbc, tx);
        when(mail.createMimeMessage()).thenAnswer(call -> new MimeMessage(Session.getInstance(new Properties())));
    }

    private void sendEverything() {
        var sender = context.getBean("emailSender");
        int sent;
        do {
            sent = ReflectionTestUtils.invokeMethod(sender, "sendDue");
        } while (sent > 0);
    }

    @Test
    @DisplayName("NFR-17 a customer with every kind of record: after closing and sending, only the closure record"
            + " holds the id, and nothing holds the name, address or phone")
    void should_leaveNothingBehind() throws Exception {
        var email = "ysolde.quarrington@example.com";
        var id = accounts.customer(email, NAME, true);
        tx.executeWithoutResult(status -> jdbc.sql("update accounts set phone = ? where id = ?")
                .param(PHONE)
                .param(id)
                .update());
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 1);
        var past = world.aClass("Raku", "2027-01-02T10:00", 4);
        var glazing = world.aClass("Glazing", "2027-01-20T10:00", 1);
        var throwing = world.aClass("Throwing", "2027-01-21T10:00", 3);
        var her = world.signIn(email);
        var ben = world.signIn(world.benEmail);
        var mira = world.signIn(world.miraEmail);
        // Her own booking with a waiter (her closing promotes him and records her as the actor), a place she waits in,
        // one that staff made, one she cancelled, a past one with a mark, a changed profile and a link asked for while
        // signed in.
        book(her, pots);
        join(ben, pots);
        book(ben, glazing);
        join(her, glazing);
        assertThat(bookFor(mira, throwing, id).status()).isEqualTo(201);
        var dropped = book(her, world.aClass("Slab", "2027-01-22T10:00", 3));
        assertThat(her.post("/api/v1/me/bookings/" + dropped + "/cancel", null).status())
                .isEqualTo(200);
        var attended = tx.execute(status -> classes.booking(past, id));
        assertThat(mira.exchange(
                                "PUT",
                                "/api/v1/staff/bookings/" + attended + "/attendance",
                                Map.of("value", "ATTENDED"))
                        .status())
                .isEqualTo(200);
        var etag = her.get("/api/v1/me/profile").headers().getFirst("ETag");
        assertThat(her.exchange(
                                "PUT",
                                "/api/v1/me/profile",
                                Map.of("name", NEW_NAME, "phone", NEW_PHONE),
                                Map.of("If-Match", etag))
                        .status())
                .isEqualTo(200);
        assertThat(her.post("/api/v1/auth/password-resets", Map.of("email", email))
                        .status())
                .isEqualTo(202);
        Awaitility.await()
                .atMost(Duration.ofSeconds(5))
                .until(() -> world.outbox().contains("RESET_PASSWORD PENDING"));
        sendEverything();
        // And one email still waiting when she closes.
        book(her, world.aClass("Coil", "2027-01-23T10:00", 3));

        // What the search finds beforehand, so that finding nothing afterwards means something.
        assertThat(stored.columnsHolding(id.toString()))
                .contains(
                        "accounts.id",
                        "accounts.updated_by",
                        "account_tokens.account_id",
                        "bookings.customer_id",
                        "bookings.created_by",
                        "bookings.cancelled_by",
                        "waitlist_entries.customer_id",
                        "email_outbox.payload",
                        "email_outbox.created_by");
        assertThat(stored.columnsHolding(email)).contains("accounts.email", "email_outbox.recipient_email");
        assertThat(stored.columnsHolding("Ysolde")).contains("accounts.name", "email_outbox.payload");
        assertThat(stored.columnsHolding(NEW_PHONE)).containsExactly("accounts.phone");

        var logs = new ListAppender<ILoggingEvent>();
        var loggers = List.of(
                "com.example.studiobooking",
                "org.springframework.security",
                "org.springframework.web",
                "org.springframework.jdbc",
                "org.hibernate");
        loggers.forEach(name -> ((Logger) LoggerFactory.getLogger(name)).setLevel(Level.DEBUG));
        logs.start();
        var root = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        root.addAppender(logs);
        try {
            assertThat(close(her).status()).isEqualTo(204);

            // Until they are sent, only the emails that are still true hold the address and name.
            assertThat(stored.columnsHolding(email)).containsExactly("email_outbox.recipient_email");
            assertThat(stored.columnsHolding("Ysolde Vantongeren")).containsExactly("email_outbox.payload");
            assertThat(stored.columnsHolding(id.toString())).containsExactly("account_closures.account_id");
            sendEverything();
            LoggerFactory.getLogger(ClosureLeavesNothingIT.class).info("log-capture-marker");
        } finally {
            root.detachAppender(logs);
            loggers.forEach(name -> ((Logger) LoggerFactory.getLogger(name)).setLevel(null));
        }

        for (var value : new String[] {email, "ysolde", "quarrington", "vantongeren", PHONE, NEW_PHONE}) {
            assertThat(stored.columnsHolding(value)).as(value).isEmpty();
        }
        assertThat(stored.columnsHolding(id.toString())).containsExactly("account_closures.account_id");
        var lines = logs.list.stream()
                .filter(event -> !event.getLoggerName().startsWith("org.springframework.web.client")
                        && !event.getLoggerName().startsWith("org.springframework.test"))
                .map(event -> event.getFormattedMessage()
                        + event.getMDCPropertyMap().values()
                        + (event.getThrowableProxy() == null
                                ? ""
                                : ThrowableProxyUtil.asString(event.getThrowableProxy())))
                .toList();
        assertThat(lines).contains("log-capture-marker[]").anyMatch(line -> line.startsWith("event=account-closed"));
        assertThat(String.join("\\n", lines))
                .doesNotContainIgnoringCase("ysolde")
                .doesNotContainIgnoringCase("vantongeren")
                .doesNotContain(PHONE, NEW_PHONE, TestAccounts.PASSWORD);
        // ADR-006: the id and the time, nothing else.
        var written = Files.readAllLines(LOG);
        assertThat(written).hasSize(1);
        var entry = JsonMapper.builder().build().readTree(written.getFirst());
        assertThat(entry.propertyNames()).containsExactly("accountId", "closedAt", "reason");
        assertThat(entry.get("accountId").asString()).isEqualTo(id.toString());
    }

    @Test
    @DisplayName("The search reads every column, one of a table that didn't exist when it was written included")
    void should_searchTablesNobodyListed() {
        tx.executeWithoutResult(status -> {
            jdbc.sql("create table added_later (note jsonb)").update();
            jdbc.sql("insert into added_later values ('{\"who\": \"Ysolde\"}')").update();
        });
        try {
            assertThat(stored.columnsHolding("ysolde")).containsExactly("added_later.note");
        } finally {
            tx.executeWithoutResult(status -> jdbc.sql("drop table added_later").update());
        }
    }

    @Test
    @DisplayName("An email skipped or failed for a closed account is emptied too")
    void should_emptyEmailsThatFailLater() {
        var her = world.signIn(world.anaEmail);
        book(her, world.aClass("Pinch pots", "2027-01-16T10:00", 1));
        assertThat(close(her).status()).isEqualTo(204);
        when(mail.createMimeMessage()).thenThrow(new IllegalStateException("no mail"));
        var sender = context.getBean("emailSender");
        for (int attempt = 0; attempt < 8; attempt++) {
            ReflectionTestUtils.invokeMethod(sender, "sendDue");
            clock.advance(Duration.ofHours(16));
        }

        assertThat(world.outbox()).contains("ACCOUNT_CLOSED FAILED", "BOOKING_CONFIRMED SKIPPED");
        assertThat(stored.columnsHolding(world.anaEmail)).isEmpty();
        assertThat(stored.columnsHolding("Ana Ruiz")).isEmpty();
    }
}
