package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Sign out in another tab while a password change is on its way, in both orders: the change stands, and nobody is
 * signed in again by it (on a shared computer the next person would be).
 */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class PasswordChangeVsSignOutIT {

    private static final String NEW_PASSWORD = "a wheel and two bags of clay";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @MockitoSpyBean
    PasswordEncoder encoder;

    @ParameterizedTest(name = "sign-out {0} the change is stored")
    @CsvSource({"before, 204", "after, 401"})
    @DisplayName("FR-18 a sign-out during a password change is not undone by it")
    void should_leaveTheSessionEnded(String order, int signOutStatus) {
        accounts.reset();
        var email = TestAccounts.uniqueEmail("ana");
        accounts.customer(email, "Ana Ruiz", true);
        var here = new ApiSession(client);
        assertThat(here.login(email, TestAccounts.PASSWORD).status()).isEqualTo(200);
        var otherTab = new ApiSession(client);
        otherTab.setCookie("SESSION", here.cookie("SESSION"));
        otherTab.setCookie("XSRF-TOKEN", here.cookie("XSRF-TOKEN"));
        var signOut = new AtomicReference<ApiSession.Answer>();
        // The encoder is called inside the change's transaction, so this request is past every check of the session.
        doAnswer(invocation -> {
                    Runnable leave = () -> signOut.set(otherTab.post("/api/v1/auth/logout", null));
                    if (order.equals("before")) {
                        leave.run();
                    } else {
                        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                            @Override
                            public void afterCommit() {
                                leave.run();
                            }
                        });
                    }
                    return invocation.callRealMethod();
                })
                .when(encoder)
                .encode(NEW_PASSWORD);

        var answer = here.post(
                "/api/v1/auth/password-change",
                Map.of("currentPassword", TestAccounts.PASSWORD, "newPassword", NEW_PASSWORD));

        assertThat(signOut.get()).isNotNull();
        assertThat(signOut.get().status()).isEqualTo(signOutStatus);
        assertThat(answer.status()).as(answer.body()).isEqualTo(204);
        assertThat(answer.headers().getOrEmpty(HttpHeaders.SET_COOKIE))
                .noneMatch(cookie -> cookie.startsWith("SESSION="));
        assertThat(here.get("/api/v1/auth/me").status()).isEqualTo(401);
        assertThat(new ApiSession(client).login(email, NEW_PASSWORD).status()).isEqualTo(200);
    }
}
