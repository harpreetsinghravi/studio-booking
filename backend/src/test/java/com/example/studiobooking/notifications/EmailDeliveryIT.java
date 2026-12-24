package com.example.studiobooking.notifications;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import tools.jackson.databind.json.JsonMapper;

/**
 * A real SMTP exchange with the pinned Mailpit image: the set-password email as the studio's staff receive it.
 * Also proves the image starts with the retention settings the compose file uses (MP_MAX_AGE, MP_MAX_MESSAGES).
 */
@IntegrationTest
class EmailDeliveryIT {

    static final GenericContainer<?> MAILPIT = new GenericContainer<>("axllent/mailpit:v1.35.1")
            .withEnv("MP_MAX_AGE", "30d")
            .withEnv("MP_MAX_MESSAGES", "500")
            .withExposedPorts(1025, 8025)
            .waitingFor(Wait.forHttp("/readyz").forPort(8025));

    static {
        MAILPIT.start();
    }

    @DynamicPropertySource
    static void mail(DynamicPropertyRegistry registry) {
        registry.add("spring.mail.host", MAILPIT::getHost);
        registry.add("spring.mail.port", () -> MAILPIT.getMappedPort(1025));
        registry.add("app.public-base-url", () -> "http://localhost:8080");
    }

    @Autowired
    EmailSender sender;

    @Autowired
    Notifications notifications;

    @Autowired
    MutableClock clock;

    @Autowired
    StaffAccountStore store;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TransactionTemplate tx;

    private final JsonMapper json = JsonMapper.builder().build();
    private final HttpClient http = HttpClient.newHttpClient();

    @BeforeEach
    void setUp() {
        accounts.reset();
    }

    private String get(String path) throws Exception {
        var request = HttpRequest.newBuilder(
                        URI.create("http://" + MAILPIT.getHost() + ":" + MAILPIT.getMappedPort(8025) + path))
                .build();
        return http.send(request, HttpResponse.BodyHandlers.ofString()).body();
    }

    @Test
    @DisplayName("AC-03.1 Mira receives the set-password email: sender, subject, 72 hours and a fragment link")
    void should_deliverTheSetPasswordEmail() throws Exception {
        var email = TestAccounts.uniqueEmail("mira");
        tx.executeWithoutResult(status -> store.invite("Mira <Chen>", email, StaffRole.TEACHER));

        assertThat(sender.sendDue()).isEqualTo(1);

        var list = json.readTree(get("/api/v1/search?query=" + java.net.URLEncoder.encode("to:" + email, "UTF-8")));
        assertThat(list.get("messages")).hasSize(1);
        var summary = list.get("messages").get(0);
        assertThat(summary.get("Subject").asString()).isEqualTo("Set your password for Fig Street Pottery");
        assertThat(summary.get("From").get("Address").asString()).isEqualTo("hello@example.com");
        assertThat(summary.get("From").get("Name").asString()).isEqualTo("Fig Street Pottery");
        var message = json.readTree(get("/api/v1/message/" + summary.get("ID").asString()));
        assertThat(message.get("Text").asString())
                .contains("Hello Mira <Chen>,")
                .contains("72 hours")
                .containsPattern("http://localhost:8080/set-password#token=[A-Za-z0-9_-]{43}")
                .contains("41 Fig Street");
        assertThat(message.get("HTML").asString())
                .contains("Hello Mira &lt;Chen&gt;,")
                .containsPattern("href=\"http://localhost:8080/set-password#token=[A-Za-z0-9_-]{43}\"");
    }

    @Test
    @DisplayName("AC-18.9 the confirmation arrives from the studio's name with the class in its subject and footer")
    void should_deliverTheBookingConfirmation() throws Exception {
        clock.reset();
        var email = TestAccounts.uniqueEmail("ana");
        tx.executeWithoutResult(status -> notifications.enqueue(new EmailRequest(
                EmailTemplate.BOOKING_CONFIRMED,
                email,
                Map.of(
                        "name", "Ana Ruiz",
                        "classTitle", "Pinch pots",
                        "teacherName", "Mira Chen",
                        "startAt", "2027-01-16T15:00:00Z",
                        "bookedAt", "2027-01-04T15:00:00Z",
                        "cancelBy", "2027-01-15T15:00:00Z"))));

        assertThat(sender.sendDue()).isEqualTo(1);

        var list = json.readTree(get("/api/v1/search?query=" + java.net.URLEncoder.encode("to:" + email, "UTF-8")));
        var summary = list.get("messages").get(0);
        assertThat(summary.get("From").get("Name").asString()).isEqualTo("Fig Street Pottery");
        assertThat(summary.get("Subject").asString()).contains("Booking confirmed", "Pinch pots");
        var text = json.readTree(get("/api/v1/message/" + summary.get("ID").asString()))
                .get("Text")
                .asString();
        assertThat(text)
                .contains("You can cancel until Fri 15 Jan 2027, 10:00 AM EST.")
                .contains("41 Fig Street");
    }
}
