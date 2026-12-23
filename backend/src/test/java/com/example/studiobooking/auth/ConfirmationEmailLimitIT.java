package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** NFR-12 (CR-2): 5 confirmation emails per address and hour, sign-ups included, and 5 shared by "+" variants. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ConfirmationEmailLimitIT {

    private static final String SIGN_UP = "/api/v1/auth/sign-up";
    private static final Instant NINE = Instant.parse("2027-01-12T09:00:00Z");
    private static final Instant ALMOST_TEN = NINE.plus(Duration.ofMinutes(59).plusSeconds(59));
    private static final Instant TEN = NINE.plus(Duration.ofHours(1));

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    PasswordResetRequests resets;

    @Autowired
    AbuseLimiter limiter;

    @BeforeEach
    void setUp() {
        accounts.reset();
        // The hourly counts live in memory and outlast a test: move past them and drop them.
        clock.set(Instant.parse("2100-01-01T00:00:00Z"));
        limiter.evictExpired();
        clock.set(NINE);
    }

    @AfterEach
    void settle() throws Exception {
        idle();
        clock.reset();
    }

    private void idle() throws Exception {
        resets.whenIdle().get(10, TimeUnit.SECONDS);
    }

    private ApiSession visitor() {
        return new ApiSession(client).fetchCsrf();
    }

    private ApiSession.Answer signUp(String email, String name) {
        var answer = visitor().post(SIGN_UP, Map.of("name", name, "email", email, "adultConfirmed", true));
        assertThat(answer.body()).isEqualTo("{\"status\":\"UNCONFIRMED\"}");
        assertThat(answer.status()).isEqualTo(201);
        return answer;
    }

    private void resend(String token) {
        assertThat(visitor()
                        .post("/api/v1/auth/email-confirmations/resend", Map.of("token", token))
                        .status())
                .isEqualTo(202);
    }

    private void reset(String email) throws Exception {
        assertThat(visitor()
                        .post("/api/v1/auth/password-resets", Map.of("email", email))
                        .status())
                .isEqualTo(202);
        idle();
    }

    private int mails(String email) {
        return outbox.rowsTo(email).size();
    }

    private String nameOf(String email) {
        return tx.execute(status -> jdbc.sql("select name from accounts where email = :email")
                .param("email", email)
                .query(String.class)
                .single());
    }

    @Test
    @DisplayName("AC-15.6 the sixth email at 59:59 after the first is neither stored nor sent; at 60:00 it is")
    void should_limitOneAddressAcrossEveryRoute() throws Exception {
        var email = "eve@example.com";
        signUp(email, "Eve Novak");
        clock.set(NINE.plusSeconds(60));
        signUp(email, "Eve Novak");
        resend(outbox.latestToken(email));
        reset(email);
        signUp(email, "Eve Novak");
        assertThat(mails(email)).isEqualTo(5);
        var lastLink = outbox.latestToken(email);

        clock.set(ALMOST_TEN);
        signUp(email, "Someone Else");
        resend(lastLink);
        reset(email);

        assertThat(mails(email)).isEqualTo(5);
        assertThat(nameOf(email)).as("nothing was stored").isEqualTo("Eve Novak");
        var check = visitor().post("/api/v1/auth/link-checks", Map.of("token", lastLink));
        assertThat(check.json().get("state").asString())
                .as("the last link keeps working")
                .isEqualTo("VALID");

        clock.set(TEN);
        signUp(email, "Someone Else");

        assertThat(mails(email)).isEqualTo(6);
        assertThat(nameOf(email)).isEqualTo("Someone Else");
    }

    @Test
    @DisplayName("AC-15.6 '+' variants share one count of five and never block the plain address")
    void should_shareOneCountBetweenVariants() throws Exception {
        for (int i = 1; i <= 5; i++) {
            signUp("ana+" + i + "@example.com", "Ana Ruiz");
        }
        assertThat(accounts.count()).as("variants are separate accounts").isEqualTo(5);
        clock.set(ALMOST_TEN);

        signUp("ana+6@example.com", "Ana Ruiz");
        signUp("ana+1@example.com", "Someone Else");
        resend(outbox.latestToken("ana+2@example.com"));
        reset("ana+3@example.com");

        assertThat(accounts.countByEmail("ana+6@example.com")).isZero();
        assertThat(nameOf("ana+1@example.com")).isEqualTo("Ana Ruiz");
        assertThat(outbox.count()).isEqualTo(5);

        signUp("ana@example.com", "Ana Ruiz");
        assertThat(mails("ana@example.com")).isEqualTo(1);

        clock.set(TEN);
        signUp("ana+6@example.com", "Ana Ruiz");
        assertThat(mails("ana+6@example.com")).isEqualTo(1);
    }

    @Test
    @DisplayName("AC-15.6 a used-up plain address doesn't block its '+' variants")
    void should_keepVariantsOpenWhenTheAddressIsFull() {
        for (int i = 0; i < 6; i++) {
            signUp("ana@example.com", "Ana Ruiz");
        }
        assertThat(mails("ana@example.com")).isEqualTo(5);

        signUp("ana+pottery@example.com", "Ana Ruiz");

        assertThat(mails("ana+pottery@example.com")).isEqualTo(1);
    }

    @Test
    @DisplayName("AC-15.4 AC-15.6 an Active address answers 409 whatever the count says, and takes no place")
    void should_judgeTheAddressBeforeTheCount() {
        var email = "ana@example.com";
        accounts.customer(email, "Ana Ruiz", true);
        for (int i = 0; i < 6; i++) {
            assertThat(visitor()
                            .post(SIGN_UP, Map.of("name", "Ana", "email", email, "adultConfirmed", true))
                            .status())
                    .isEqualTo(409);
        }
        accounts.reset();

        for (int i = 0; i < 6; i++) {
            signUp(email, "Ana Ruiz");
        }
        assertThat(mails(email)).as("all five places were free").isEqualTo(5);
        tx.executeWithoutResult(status -> jdbc.sql("""
                        update accounts set status = 'ACTIVE', password_hash = '{noop}x', email_confirmed_at = now()""").update());
        assertThat(visitor()
                        .post(SIGN_UP, Map.of("name", "Ana", "email", email, "adultConfirmed", true))
                        .status())
                .as("over the limit, still told the address is in use")
                .isEqualTo(409);
    }

    @Test
    @DisplayName("AC-15.6 a sign-up that fails gives its place back; one that runs again after a race counts once")
    void should_countAFailedOrRepeatedCommandOnce() throws Exception {
        var email = "eve@example.com";
        var locks = new LockWaits(jdbc, tx);
        // The other sign-up, not committed yet: ours can't see it, loses the unique index and runs again.
        var raced = locks.behind(() -> accounts.customer(email, "Someone", false), List.of((Supplier<ApiSession.Answer>)
                () -> signUp(email, "Eve Novak")));
        assertThat(raced).hasSize(1);
        assertThat(mails(email)).isEqualTo(1);

        // Held for longer than the lock timeout: 503, nothing sent.
        var busy = new ArrayList<Integer>();
        tx.executeWithoutResult(status -> {
            jdbc.sql("select id from accounts where email = :email for update")
                    .param("email", email)
                    .query(java.util.UUID.class)
                    .single();
            busy.add(java.util.concurrent.CompletableFuture.supplyAsync(() -> visitor()
                            .post(SIGN_UP, Map.of("name", "Eve", "email", email, "adultConfirmed", true))
                            .status())
                    .join());
        });
        assertThat(busy).containsExactly(503);
        assertThat(mails(email)).isEqualTo(1);

        for (int i = 0; i < 6; i++) {
            signUp(email, "Eve Novak");
        }
        assertThat(mails(email)).as("four places were left").isEqualTo(5);
    }

    @Test
    @DisplayName("AC-15.6 with one place left, eight sign-ups at once send one email and leave one usable link (x3)")
    void should_holdTheLimitForSimultaneousSignUps() throws Exception {
        for (int round = 0; round < 3; round++) {
            var email = TestAccounts.uniqueEmail("limit" + round);
            for (int i = 0; i < 4; i++) {
                signUp(email, "Eve Novak");
            }
            var requests = new ArrayList<Supplier<ApiSession.Answer>>();
            for (int i = 0; i < 8; i++) {
                requests.add(() -> signUp(email, "Eve Novak"));
            }

            LockWaits.together(requests);

            assertThat(mails(email)).isEqualTo(5);
            assertThat(accounts.countByEmail(email)).isEqualTo(1);
            assertThat(tx.<Long>execute(status -> jdbc.sql("""
                                    select count(*) from account_tokens t join accounts a on a.id = t.account_id
                                    where a.email = :email and t.superseded_at is null""")
                            .param("email", email)
                            .query(Long.class)
                            .single()))
                    .isEqualTo(1);
        }
    }
}
