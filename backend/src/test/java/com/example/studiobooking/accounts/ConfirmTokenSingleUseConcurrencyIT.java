package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.ArrayList;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** ADR-004 §3: one confirmation link used by several requests at once confirms once (the rows are locked). */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class ConfirmTokenSingleUseConcurrencyIT {

    private static final int REQUESTS = 4;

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

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
    }

    @Test
    @DisplayName("AC-16.1 AC-16.4 four requests with one link: one CONFIRMED, the rest ALREADY_CONFIRMED (x10)")
    void should_confirmOnce() throws Exception {
        for (int round = 0; round < 10; round++) {
            var email = TestAccounts.uniqueEmail("race" + round);
            var signUp = new ApiSession(client)
                    .fetchCsrf()
                    .post(
                            "/api/v1/auth/sign-up",
                            Map.of(
                                    "name",
                                    "Race Runner",
                                    "email",
                                    email,
                                    "password",
                                    "kiln-glaze-22xq",
                                    "adultConfirmed",
                                    true));
            assertThat(signUp.status()).isEqualTo(201);
            var token = outbox.latestToken(email);
            var go = new CountDownLatch(1);
            var results = new ArrayList<Future<ApiSession.Answer>>();
            var answers = new ArrayList<ApiSession.Answer>();
            try (var pool = Executors.newFixedThreadPool(REQUESTS)) {
                var sessions = IntStream.range(0, REQUESTS)
                        .mapToObj(i -> new ApiSession(client).fetchCsrf())
                        .toList();
                for (var session : sessions) {
                    results.add(pool.submit(() -> {
                        go.await();
                        return session.post("/api/v1/auth/email-confirmations", Map.of("token", token));
                    }));
                }
                go.countDown();
                for (var result : results) {
                    answers.add(result.get());
                }
            }

            assertThat(answers).extracting(ApiSession.Answer::status).containsOnly(200);
            assertThat(answers)
                    .extracting(answer -> answer.json().get("outcome").asString())
                    .containsExactlyInAnyOrder(
                            "CONFIRMED", "ALREADY_CONFIRMED", "ALREADY_CONFIRMED", "ALREADY_CONFIRMED");
            var versions = tx.execute(status ->
                    jdbc.sql("""
                            select a.version * 10 + t.version from accounts a
                            join account_tokens t on t.account_id = a.id where a.email = :email""").param("email", email).query(Long.class).single());
            assertThat(versions).as("account and link were each written once").isEqualTo(11);
        }
    }
}
