package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.util.ArrayList;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/** The lock-out holds against guesses sent all at once, not only one after another (NFR-12, threat S-1). */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class SignInBurstIT {

    private static final int PARALLEL = 40;

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Test
    @DisplayName("AC-02.3 40 wrong passwords at the same moment: exactly 5 are checked, the other 35 are locked out")
    void should_checkAtMostFivePasswordsInABurst() throws Exception {
        var email = TestAccounts.uniqueEmail("burst");
        accounts.active(email, "Mira Chen", Role.TEACHER);
        var sessions = IntStream.range(0, PARALLEL)
                .mapToObj(i -> new ApiSession(client).fetchCsrf())
                .toList();
        var go = new CountDownLatch(1);
        var statuses = new ArrayList<Integer>();

        try (var pool = Executors.newFixedThreadPool(PARALLEL)) {
            var futures = IntStream.range(0, PARALLEL)
                    .mapToObj(i -> pool.submit(() -> {
                        go.await();
                        return sessions.get(i)
                                .post("/api/v1/auth/login", Map.of("email", email, "password", "wrong guess " + i))
                                .status();
                    }))
                    .toList();
            go.countDown();
            for (var future : futures) {
                statuses.add(future.get());
            }
        }

        assertThat(statuses).filteredOn(status -> status == 401).hasSize(5);
        assertThat(statuses).filteredOn(status -> status == 423).hasSize(PARALLEL - 5);
        assertThat(new ApiSession(client).login(email, TestAccounts.PASSWORD).status())
                .isEqualTo(423);
    }
}
