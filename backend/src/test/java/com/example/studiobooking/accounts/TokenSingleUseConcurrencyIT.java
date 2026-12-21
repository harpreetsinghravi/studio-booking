package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/** FR-75, ADR-004 §3: one link, two parallel requests, exactly one wins (the token row is locked). */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class TokenSingleUseConcurrencyIT {

    @Autowired
    RestTestClient client;

    @Autowired
    StaffAccountStore store;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    org.springframework.transaction.support.TransactionTemplate tx;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
    }

    @Test
    @DisplayName("FR-75 two parallel password-sets with one link: exactly one 204, the other 422 link-used (x10)")
    void should_letExactlyOneRequestUseTheLink() throws Exception {
        for (int round = 0; round < 10; round++) {
            var email = TestAccounts.uniqueEmail("race" + round);
            tx.executeWithoutResult(status ->
                    store.invite("Race Runner", email, com.example.studiobooking.accounts.dto.StaffRole.TEACHER));
            var token = outbox.latestToken(email);
            var go = new CountDownLatch(1);
            var results = new ArrayList<Future<ApiSession.Answer>>();
            try (var pool = Executors.newFixedThreadPool(2)) {
                var sessions = IntStream.range(0, 2)
                        .mapToObj(i -> new ApiSession(client).fetchCsrf())
                        .toList();
                for (int i = 0; i < 2; i++) {
                    var session = sessions.get(i);
                    var password = "kiln-glaze-race-" + i + "-x";
                    results.add(pool.submit(() -> {
                        go.await();
                        return session.post(
                                "/api/v1/auth/password-sets", Map.of("token", token, "newPassword", password));
                    }));
                }
                go.countDown();
                List<ApiSession.Answer> answers = new ArrayList<>();
                for (var future : results) {
                    answers.add(future.get());
                }

                assertThat(answers).extracting(ApiSession.Answer::status).containsExactlyInAnyOrder(204, 422);
                var loser = answers.stream()
                        .filter(a -> a.status() == 422)
                        .findFirst()
                        .orElseThrow();
                assertThat(loser.json().get("type").asString()).endsWith("/link-used");
            }
            assertThat(accounts.statusOf(accountId(email))).isEqualTo("ACTIVE");
        }
    }

    private java.util.UUID accountId(String email) {
        return store
                .list(0, 100, com.example.studiobooking.accounts.dto.StaffSort.CREATED_AT_DESC, null)
                .content()
                .stream()
                .filter(a -> email.equals(a.email()))
                .findFirst()
                .orElseThrow()
                .id();
    }
}
