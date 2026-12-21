package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.MutableClock;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** The NFR-12 windows exactly, with a fixed clock (ADR-007). No Spring context. */
class AbuseLimiterTest {

    private static final Instant T0 = Instant.parse("2027-01-12T09:00:00Z");

    private final MutableClock clock = new MutableClock();
    private AbuseLimiter limiter;

    @BeforeEach
    void setUp() {
        clock.set(T0);
        limiter = new AbuseLimiter(clock, new AbuseLimitProperties(30));
    }

    @Test
    @DisplayName("AC-02.3 the 5th failure inside 15 minutes blocks the address, even before the 6th attempt")
    void should_blockAfterFifthFailure() {
        for (int i = 0; i < 4; i++) {
            limiter.recordFailure("mira@example.com");
            assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
            clock.advance(Duration.ofMinutes(1));
        }
        limiter.recordFailure("mira@example.com");

        // Failures at 09:00..09:04 -> the 5th at 09:04 blocks until 09:19, as in the story's example.
        assertThat(limiter.blockedUntil("mira@example.com")).contains(T0.plus(Duration.ofMinutes(19)));
    }

    @Test
    @DisplayName("AC-02.3 the block lasts exactly 15 minutes: still blocked 1 second early, open on the dot")
    void should_unblockExactlyAfterFifteenMinutes() {
        for (int i = 0; i < 5; i++) {
            limiter.recordFailure("mira@example.com");
        }
        var until = limiter.blockedUntil("mira@example.com").orElseThrow();
        assertThat(until).isEqualTo(T0.plus(AbuseLimiter.BLOCK));

        clock.set(until.minusSeconds(1));
        assertThat(limiter.blockedUntil("mira@example.com")).isPresent();
        clock.set(until);
        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
    }

    @Test
    @DisplayName("AC-02.3 failures older than 15 minutes don't count: the 5th failure then starts no block")
    void should_forgetFailuresOutsideTheWindow() {
        for (int i = 0; i < 4; i++) {
            limiter.recordFailure("mira@example.com");
        }
        clock.advance(AbuseLimiter.WINDOW.plusSeconds(1));
        limiter.recordFailure("mira@example.com");

        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
    }

    @Test
    @DisplayName("FR-17 a successful sign-in resets the count of consecutive failures")
    void should_resetOnSuccess() {
        for (int i = 0; i < 4; i++) {
            limiter.recordFailure("mira@example.com");
        }
        limiter.recordSuccess("mira@example.com");
        limiter.recordFailure("mira@example.com");

        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
    }

    @Test
    @DisplayName("FR-16 unknown addresses are blocked exactly like known ones, and case doesn't matter")
    void should_treatEveryAddressTheSame() {
        for (int i = 0; i < 5; i++) {
            limiter.recordFailure("Nobody@Example.com ");
        }

        assertThat(limiter.blockedUntil("nobody@example.com")).isPresent();
        assertThat(limiter.blockedUntil("somebody-else@example.com")).isEmpty();
    }

    @Test
    @DisplayName("NFR-12 the 31st sign-in attempt from one IP within 15 minutes is refused with the time to retry")
    void should_limitAttemptsPerIp() {
        for (int i = 0; i < 30; i++) {
            assertThat(limiter.acquireIp("203.0.113.7")).isEmpty();
            clock.advance(Duration.ofSeconds(10));
        }
        // 30 attempts over 300 s. The oldest (09:00:00) leaves the window at 09:15:00.
        var refused = limiter.acquireIp("203.0.113.7");

        assertThat(refused).contains(T0.plus(AbuseLimiter.WINDOW));
        assertThat(limiter.acquireIp("203.0.113.8"))
                .as("another address is unaffected")
                .isEmpty();
    }

    @Test
    @DisplayName("NFR-12 the IP window slides: one second before the oldest attempt leaves it is refused, then allowed")
    void should_slideTheIpWindow() {
        for (int i = 0; i < 30; i++) {
            limiter.acquireIp("203.0.113.7");
        }
        clock.set(T0.plus(AbuseLimiter.WINDOW).minusSeconds(1));
        assertThat(limiter.acquireIp("203.0.113.7")).isPresent();

        clock.set(T0.plus(AbuseLimiter.WINDOW).plusSeconds(1));
        assertThat(limiter.acquireIp("203.0.113.7")).isEmpty();
    }

    @Test
    @DisplayName("ADR-007 expired state is evicted, so memory doesn't grow with every address ever seen")
    void should_evictExpiredState() {
        limiter.recordFailure("a@example.com");
        limiter.acquireIp("203.0.113.7");
        assertThat(limiter.trackedKeys()).isEqualTo(2);

        clock.advance(AbuseLimiter.WINDOW.plusSeconds(1));
        limiter.evictExpired();

        assertThat(limiter.trackedKeys()).isZero();
    }

    @Test
    @DisplayName("ADR-007 a blocked address is kept until the block ends, even after its failures aged out")
    void should_keepActiveBlocks() {
        for (int i = 0; i < 5; i++) {
            limiter.recordFailure("a@example.com");
        }
        clock.advance(Duration.ofMinutes(14));
        limiter.evictExpired();

        assertThat(limiter.blockedUntil("a@example.com")).isPresent();
    }
}
