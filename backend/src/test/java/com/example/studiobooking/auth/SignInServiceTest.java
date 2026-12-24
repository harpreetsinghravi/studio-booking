package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.support.MutableClock;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

class SignInServiceTest {

    private static final Instant T0 = Instant.parse("2027-01-12T09:00:00Z");

    private final MutableClock clock = new MutableClock();
    private final AuthenticationManager manager = mock(AuthenticationManager.class);
    private SignInService service;

    @BeforeEach
    void setUp() {
        clock.set(T0);
        service = new SignInService(manager, new AbuseLimiter(clock, new AbuseLimitProperties(30, 5)), clock);
    }

    private void fail() {
        when(manager.authenticate(any())).thenThrow(new BadCredentialsException("no"));
    }

    @Test
    @DisplayName("AC-02.3 five wrong passwords lock the address: the 6th attempt is refused with the unlock time, "
            + "even with the right password, and the password is not even checked")
    void should_lockAfterFiveFailures() {
        fail();
        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> service.signIn("mira@example.com", "wrong", "198.51.100.1"))
                    .isInstanceOf(BadCredentialsException.class);
            clock.advance(Duration.ofMinutes(1));
        }
        // Failures at 09:00..09:04; it is now 09:05. The story's example: refused until 09:19.
        org.mockito.Mockito.clearInvocations(manager);

        assertThatThrownBy(() -> service.signIn("mira@example.com", "right", "198.51.100.1"))
                .isInstanceOfSatisfying(SignInLockedException.class, e -> {
                    assertThat(e.extensions()).containsEntry("retryAt", "2027-01-12T09:19:00Z");
                    assertThat(e.retryAfterSeconds()).isEqualTo(14 * 60);
                });
        verify(manager, never()).authenticate(any());
    }

    @Test
    @DisplayName("AC-02.3 once the 15 minutes pass the right password signs in again")
    void should_unlockAfterTheBlock() {
        fail();
        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> service.signIn("mira@example.com", "wrong", "198.51.100.1"));
        }
        var ok = UsernamePasswordAuthenticationToken.authenticated("principal", null, java.util.List.of());
        org.mockito.Mockito.doReturn(ok).when(manager).authenticate(any());

        clock.advance(Duration.ofMinutes(15).minusSeconds(1));
        assertThatThrownBy(() -> service.signIn("mira@example.com", "right", "198.51.100.1"))
                .isInstanceOf(SignInLockedException.class);
        clock.advance(Duration.ofSeconds(1));

        assertThat(service.signIn("mira@example.com", "right", "198.51.100.1")).isSameAs(ok);
    }

    @Test
    @DisplayName("FR-16 an unknown address locks after five failures exactly like a known one")
    void should_lockUnknownAddressesToo() {
        fail();
        for (int i = 0; i < 5; i++) {
            var ip = "198.51.100." + (i + 1);
            assertThatThrownBy(() -> service.signIn("nobody@example.com", "x", ip));
        }

        assertThatThrownBy(() -> service.signIn("nobody@example.com", "x", "198.51.100.99"))
                .isInstanceOf(SignInLockedException.class);
    }

    @Test
    @DisplayName("FR-17 a successful sign-in resets the failure count")
    void should_resetTheCountOnSuccess() {
        fail();
        for (int i = 0; i < 4; i++) {
            assertThatThrownBy(() -> service.signIn("mira@example.com", "wrong", "198.51.100.1"));
        }
        org.mockito.Mockito.doReturn(UsernamePasswordAuthenticationToken.authenticated("p", null, java.util.List.of()))
                .when(manager)
                .authenticate(any());
        service.signIn("mira@example.com", "right", "198.51.100.1");
        fail();

        assertThatThrownBy(() -> service.signIn("mira@example.com", "wrong", "198.51.100.1"))
                .isInstanceOf(BadCredentialsException.class);
    }

    @Test
    @DisplayName("NFR-12 the 31st attempt from one IP in 15 minutes answers rate-limited with Retry-After, "
            + "whoever signs in")
    void should_limitAnIpAddress() {
        fail();
        for (int i = 0; i < 30; i++) {
            var email = "user" + i + "@example.com";
            assertThatThrownBy(() -> service.signIn(email, "x", "203.0.113.7"))
                    .isInstanceOf(BadCredentialsException.class);
        }

        assertThatThrownBy(() -> service.signIn("another@example.com", "x", "203.0.113.7"))
                .isInstanceOfSatisfying(
                        RateLimitedException.class,
                        e -> assertThat(e.retryAfterSeconds()).isEqualTo(15 * 60));
    }

    @Test
    @DisplayName("NFR-12 40 wrong passwords at once reach the password check 5 times at most")
    void should_checkAtMostFivePasswordsAtOnce() throws Exception {
        var checks = new java.util.concurrent.atomic.AtomicInteger();
        var fiveIn = new java.util.concurrent.CountDownLatch(5);
        var finish = new java.util.concurrent.CountDownLatch(1);
        when(manager.authenticate(any())).thenAnswer(call -> {
            checks.incrementAndGet();
            fiveIn.countDown();
            finish.await(5, java.util.concurrent.TimeUnit.SECONDS);
            throw new BadCredentialsException("no");
        });

        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(41)) {
            var results = new java.util.ArrayList<java.util.concurrent.Future<?>>();
            for (int i = 0; i < 40; i++) {
                var ip = "198.51.100." + i;
                results.add(pool.submit(() -> service.signIn("mira@example.com", "wrong", ip)));
            }
            assertThat(fiveIn.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            // F-01: the right password, sent while the five guesses are still being checked, doesn't get in.
            var rightOne = pool.submit(() -> service.signIn("mira@example.com", "right", "198.51.100.200"));
            finish.countDown();
            var locked = 0;
            for (var result : results) {
                try {
                    result.get();
                } catch (java.util.concurrent.ExecutionException e) {
                    locked += e.getCause() instanceof SignInLockedException ? 1 : 0;
                }
            }
            assertThat(locked).isEqualTo(35);
            assertThatThrownBy(rightOne::get).hasCauseInstanceOf(SignInLockedException.class);
        }
        assertThat(checks).hasValue(5);
    }

    @Test
    @DisplayName("NFR-12 a check that ends in an unexpected error counts nothing and gives its place back")
    void should_releaseThePlaceOnAnyError() {
        when(manager.authenticate(any())).thenThrow(new IllegalStateException("database down"));

        for (int i = 0; i < 12; i++) {
            assertThatThrownBy(() -> service.signIn("mira@example.com", "right", "198.51.100.1"))
                    .isInstanceOf(IllegalStateException.class);
        }
    }
}
