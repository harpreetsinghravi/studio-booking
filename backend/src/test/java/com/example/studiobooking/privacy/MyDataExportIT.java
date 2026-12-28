package com.example.studiobooking.privacy;

import static com.example.studiobooking.privacy.PrivacyWorld.book;
import static com.example.studiobooking.privacy.PrivacyWorld.bookFor;
import static com.example.studiobooking.privacy.PrivacyWorld.join;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.SqlStatements;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class MyDataExportIT {

    private static final String EXPORT = "/api/v1/me/data-export";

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

    private PrivacyWorld world;

    /** The clock belongs to the whole test context: the next class must find it running. */
    @AfterEach
    void restoreClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() {
        world = new PrivacyWorld(client, accounts, classes, clock, jdbc, tx);
    }

    @Test
    @DisplayName("AC-36.1 three bookings, one entry and one mark, staff-made ones included; no staff name or id and"
            + " nobody else's data; not cached; no personal data in the file name")
    void should_exportEverythingOfHersAndNothingElse() {
        var past = world.aClass("Raku", "2027-01-02T10:00", 4);
        var pots = world.aClass("Pinch pots", "2027-01-16T10:00", 4);
        var throwing = world.aClass("Throwing", "2027-01-17T10:00", 4);
        var glazing = world.aClass("Glazing", "2027-01-20T10:00", 1);
        var ana = world.signIn(world.anaEmail);
        var ben = world.signIn(world.benEmail);
        var mira = world.signIn(world.miraEmail);
        var attended = tx.execute(status -> classes.booking(past, world.ana));
        assertThat(mira.exchange(
                                "PUT",
                                "/api/v1/staff/bookings/" + attended + "/attendance",
                                Map.of("value", "ATTENDED"))
                        .status())
                .isEqualTo(200);
        book(ana, pots);
        assertThat(bookFor(mira, throwing, world.ana).status()).isEqualTo(201);
        book(ben, glazing);
        var entry = join(ana, glazing);
        book(ben, pots);

        var answer = ana.get(EXPORT);

        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        assertThat(answer.headers().getFirst("Content-Disposition"))
                .isEqualTo("attachment; filename=\"studio-booking-my-data-2027-01-04.json\"");
        assertThat(answer.headers().getFirst("Cache-Control")).contains("no-store");
        assertThat(answer.headers().getContentType().toString()).startsWith("application/json");
        var file = answer.json();
        assertThat(file.propertyNames())
                .containsExactlyInAnyOrder("exportedAt", "account", "bookings", "waitlistEntries", "attendanceMarks");
        var account = file.get("account");
        assertThat(account.propertyNames())
                .containsExactlyInAnyOrder(
                        "id",
                        "name",
                        "email",
                        "phone",
                        "status",
                        "signedUpAt",
                        "adultConfirmedAt",
                        "emailConfirmedAt",
                        "lastSignInAt",
                        "deletionDueAt");
        assertThat(account.get("name").asString()).isEqualTo("Ana Ruiz");
        assertThat(account.get("email").asString()).isEqualTo(world.anaEmail);
        assertThat(account.get("lastSignInAt").asString()).isEqualTo("2027-01-04T15:00:00Z");
        assertThat(file.get("bookings")).hasSize(3);
        assertThat(file.get("bookings").valueStream().map(b -> b.get("source").asString()))
                .contains("STAFF", "SELF");
        assertThat(file.get("bookings")
                        .valueStream()
                        .filter(b -> !b.get("attendance").isNull()))
                .hasSize(1);
        assertThat(file.get("waitlistEntries")).hasSize(1);
        assertThat(file.get("waitlistEntries").get(0).get("id").asString()).isEqualTo(entry);
        assertThat(file.get("waitlistEntries").get(0).get("position").asInt()).isEqualTo(1);
        var mark = file.get("attendanceMarks").get(0);
        assertThat(mark.get("bookingId").asString()).isEqualTo(attended.toString());
        assertThat(mark.get("classTitle").asString()).isEqualTo("Raku");
        assertThat(mark.get("value").asString()).isEqualTo("ATTENDED");
        assertThat(answer.body())
                .doesNotContain("Mira", "Chen", world.miraEmail, world.mira.toString())
                .doesNotContain("Ben", world.benEmail, world.ben.toString())
                .doesNotContain("password", "bcrypt", "sessionEpoch");
    }

    @Test
    @DisplayName("AC-36.2 no bookings: her details and empty lists")
    void should_exportAnEmptyHistory() {
        var file = world.signIn(world.anaEmail).get(EXPORT).json();

        assertThat(file.get("account").get("email").asString()).isEqualTo(world.anaEmail);
        assertThat(file.get("bookings")).isEmpty();
        assertThat(file.get("waitlistEntries")).isEmpty();
        assertThat(file.get("attendanceMarks")).isEmpty();
    }

    @Test
    @DisplayName("AC-36.3 Ben gets his own file and no way to ask for Ana's; staff and visitors are refused")
    void should_onlyEverExportTheSessionsAccount() {
        var ana = world.signIn(world.anaEmail);
        book(ana, world.aClass("Pinch pots", "2027-01-16T10:00", 4));
        var ben = world.signIn(world.benEmail);

        var own = ben.get(EXPORT + "?accountId=" + world.ana);

        assertThat(own.status()).isEqualTo(200);
        assertThat(own.json().get("account").get("id").asString()).isEqualTo(world.ben.toString());
        assertThat(own.json().get("bookings")).isEmpty();
        assertThat(ben.get(EXPORT + "/" + world.ana).status()).isEqualTo(404);
        assertThat(world.signIn(world.miraEmail).get(EXPORT).status()).isEqualTo(403);
        assertThat(new com.example.studiobooking.support.ApiSession(client)
                        .get(EXPORT)
                        .status())
                .isEqualTo(401);
    }

    @Test
    @DisplayName("NFR-01 the same statements for one record as for nine")
    void should_notGrowWithTheHistory() {
        var ana = world.signIn(world.anaEmail);
        book(ana, world.aClass("Class 0", "2027-01-16T10:00", 4));
        var few = SqlStatements.count(
                entityManagers, () -> assertThat(ana.get(EXPORT).status()).isEqualTo(200));
        for (int i = 1; i < 9; i++) {
            book(ana, world.aClass("Class " + i, "2027-01-17T1" + i + ":00", 4));
        }

        var many = SqlStatements.count(
                entityManagers, () -> assertThat(ana.get(EXPORT).status()).isEqualTo(200));

        assertThat(many).isEqualTo(few);
    }
}
