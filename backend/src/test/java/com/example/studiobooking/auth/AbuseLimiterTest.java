package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
        limiter = new AbuseLimiter(clock, new AbuseLimitProperties(30, 5));
    }

    @Test
    @DisplayName("FR-17 forgetting an address clears its failures and its block, and no other address's")
    void should_forgetFailuresAndBlock() {
        for (int i = 0; i < 5; i++) {
            fail("mira@example.com");
            fail("jo@example.com");
        }

        limiter.forgetFailures(" Mira@Example.com");

        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
        assertThat(limiter.blockedUntil("jo@example.com")).isPresent();
        for (int i = 0; i < 4; i++) {
            fail("mira@example.com");
        }
        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
        fail("mira@example.com");
        assertThat(limiter.blockedUntil("mira@example.com")).isPresent();
    }

    @Test
    @DisplayName("FR-17 checks in progress keep their places, and their failures don't count once forgotten")
    void should_keepChecksInProgressWhenForgetting() {
        var running = new java.util.ArrayList<AbuseLimiter.Attempt>();
        for (int i = 0; i < 5; i++) {
            running.add(attempt("mira@example.com"));
        }

        limiter.forgetFailures("mira@example.com");

        assertThat(limiter.trackedKeys()).as("the five places are still taken").isEqualTo(1);
        running.forEach(AbuseLimiter.Attempt::failed);
        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
        assertThat(limiter.trackedKeys()).isZero();
        for (int i = 0; i < 5; i++) {
            fail("mira@example.com");
        }
        assertThat(limiter.blockedUntil("mira@example.com")).isPresent();
    }

    @Test
    @DisplayName("FR-17 an attempt waiting for a place goes ahead as soon as the failures are forgotten")
    void should_wakeAWaiterWhenForgetting() throws Exception {
        for (int i = 0; i < 4; i++) {
            fail("mira@example.com");
        }
        var running = attempt("mira@example.com");
        try (var pool = java.util.concurrent.Executors.newSingleThreadExecutor()) {
            var waiting = pool.submit(() -> limiter.reserve("mira@example.com"));
            assertThatThrownBy(() -> waiting.get(200, java.util.concurrent.TimeUnit.MILLISECONDS))
                    .isInstanceOf(java.util.concurrent.TimeoutException.class);

            limiter.forgetFailures("mira@example.com");

            assertThat(waiting.get(5, java.util.concurrent.TimeUnit.SECONDS)).isInstanceOf(AbuseLimiter.Attempt.class);
        }
        running.close();
    }

    @Test
    @DisplayName("NFR-12 forgetting an address's failures leaves the per-IP count and the reset requests as they were")
    void should_keepOtherCountsWhenForgetting() {
        for (int i = 0; i < 30; i++) {
            limiter.acquireIp("203.0.113.7");
        }
        for (int i = 0; i < 5; i++) {
            limiter.acquireResetRequest("mira@example.com");
        }

        limiter.forgetFailures("mira@example.com");

        assertThat(limiter.acquireIp("203.0.113.7")).isPresent();
        assertThat(limiter.acquireResetRequest("mira@example.com")).isEmpty();
    }

    @Test
    @DisplayName("AC-02.3 the 5th failure inside 15 minutes blocks the address, even before the 6th attempt")
    void should_blockAfterFifthFailure() {
        for (int i = 0; i < 4; i++) {
            fail("mira@example.com");
            assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
            clock.advance(Duration.ofMinutes(1));
        }
        fail("mira@example.com");

        // Failures at 09:00..09:04 -> the 5th at 09:04 blocks until 09:19, as in the story's example.
        assertThat(limiter.blockedUntil("mira@example.com")).contains(T0.plus(Duration.ofMinutes(19)));
    }

    @Test
    @DisplayName("AC-02.3 the block lasts exactly 15 minutes: still blocked 1 second early, open on the dot")
    void should_unblockExactlyAfterFifteenMinutes() {
        for (int i = 0; i < 5; i++) {
            fail("mira@example.com");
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
            fail("mira@example.com");
        }
        clock.advance(AbuseLimiter.WINDOW.plusSeconds(1));
        fail("mira@example.com");

        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
    }

    @Test
    @DisplayName("FR-17 a successful sign-in resets the count of consecutive failures")
    void should_resetOnSuccess() {
        for (int i = 0; i < 4; i++) {
            fail("mira@example.com");
        }
        attempt("mira@example.com").succeeded();
        fail("mira@example.com");

        assertThat(limiter.blockedUntil("mira@example.com")).isEmpty();
    }

    @Test
    @DisplayName("FR-16 unknown addresses are blocked exactly like known ones, and case doesn't matter")
    void should_treatEveryAddressTheSame() {
        for (int i = 0; i < 5; i++) {
            fail("Nobody@Example.com ");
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
        fail("a@example.com");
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
            fail("a@example.com");
        }
        clock.advance(Duration.ofMinutes(14));
        limiter.evictExpired();

        assertThat(limiter.blockedUntil("a@example.com")).isPresent();
    }

    @Test
    @DisplayName(
            "NFR-12 no more than five checks of one address run at once, and an abandoned one gives its place back")
    void should_reserveAtMostFivePlaces() {
        for (int i = 0; i < 4; i++) {
            fail("mira@example.com");
        }
        var fifth = attempt("mira@example.com");
        fifth.close();

        attempt("mira@example.com").failed();

        assertThat(limiter.reserve("mira@example.com")).isInstanceOf(AbuseLimiter.Blocked.class);
    }

    @Test
    @DisplayName("ADR-007 a full limiter drops unblocked addresses first, the longest untouched first")
    void should_keepBlocksWhenFull() {
        limiter = new AbuseLimiter(clock, new AbuseLimitProperties(30, 5), 20);
        for (int i = 0; i < 10; i++) {
            for (int n = 0; n < 5; n++) {
                fail("blocked" + i + "@example.com");
            }
        }
        for (int i = 0; i < 200; i++) {
            clock.advance(Duration.ofSeconds(1));
            fail("filler" + i + "@example.com");
        }
        for (int i = 0; i < 4; i++) {
            fail("recent@example.com");
        }
        clock.advance(Duration.ofSeconds(1));
        fail("one-more@example.com");

        assertThat(limiter.trackedKeys()).isLessThanOrEqualTo(20);
        for (int i = 0; i < 10; i++) {
            assertThat(limiter.blockedUntil("blocked" + i + "@example.com"))
                    .as("block %d", i)
                    .isPresent();
        }
        fail("recent@example.com");
        assertThat(limiter.blockedUntil("recent@example.com"))
                .as("the newest counts survive")
                .isPresent();
    }

    @Test
    @DisplayName("ADR-007 the per-address map is bounded too, keeping addresses that are over their limit")
    void should_boundTheIpMap() {
        limiter = new AbuseLimiter(clock, new AbuseLimitProperties(2, 5), 10);
        limiter.acquireIp("203.0.113.1");
        limiter.acquireIp("203.0.113.1");
        for (int i = 0; i < 100; i++) {
            clock.advance(Duration.ofSeconds(1));
            limiter.acquireIp("198.51.100." + i);
        }

        assertThat(limiter.trackedKeys()).isLessThanOrEqualTo(10);
        assertThat(limiter.acquireIp("203.0.113.1")).isPresent();
    }

    private AbuseLimiter.Attempt attempt(String email) {
        return (AbuseLimiter.Attempt) limiter.reserve(email);
    }

    private void fail(String email) {
        attempt(email).failed();
    }

    @Test
    @DisplayName("NFR-12 an address gets 5 reset requests an hour, in any letter case, and more an hour later")
    void should_limitResetRequestsPerAddress() {
        for (int i = 0; i < 5; i++) {
            assertThat(limiter.acquireResetRequest("Mira@Example.com ")).isPresent();
        }
        assertThat(limiter.acquireResetRequest("mira@example.com")).isEmpty();
        assertThat(limiter.acquireResetRequest("zed@example.com")).isPresent();

        clock.set(T0.plus(Duration.ofHours(1)).minusSeconds(1));
        limiter.evictExpired();
        assertThat(limiter.acquireResetRequest("mira@example.com")).isEmpty();

        clock.set(T0.plus(Duration.ofHours(1)));
        assertThat(limiter.acquireResetRequest("mira@example.com")).isPresent();
    }

    @Test
    @DisplayName("NFR-12 a place given back can be taken again, and leaves no state behind")
    void should_giveAResetPlaceBack() {
        var places = new java.util.ArrayList<java.time.Instant>();
        for (int i = 0; i < 5; i++) {
            places.add(limiter.acquireResetRequest("mira@example.com").orElseThrow());
        }

        limiter.releaseResetRequest("Mira@example.com ", places.getFirst());

        assertThat(limiter.acquireResetRequest("mira@example.com")).isPresent();
        assertThat(limiter.acquireResetRequest("mira@example.com")).isEmpty();
        places.forEach(place -> limiter.releaseResetRequest("mira@example.com", place));
        limiter.releaseResetRequest("never-asked@example.com", places.getFirst());
        assertThat(limiter.trackedKeys()).isZero();
    }

    @Test
    @DisplayName("NFR-12 reset-request state is bounded and evicted after its hour")
    void should_boundAndEvictResetRequests() {
        var small = new AbuseLimiter(clock, new AbuseLimitProperties(30, 5), 10);
        for (int i = 0; i < 5; i++) {
            small.acquireResetRequest("mira@example.com");
        }
        for (int i = 0; i < 100; i++) {
            clock.advance(Duration.ofSeconds(1));
            small.acquireResetRequest("flood" + i + "@example.com");
        }
        assertThat(small.trackedKeys()).isLessThanOrEqualTo(10);
        assertThat(small.acquireResetRequest("mira@example.com"))
                .as("a full address stays limited while others can go")
                .isEmpty();

        clock.advance(Duration.ofHours(1));
        small.evictExpired();
        assertThat(small.trackedKeys()).isZero();
    }

    @Test
    @DisplayName("NFR-12 confirmation emails have their own five an hour, apart from reset requests")
    void should_countConfirmationEmailsApart() {
        for (int i = 0; i < 5; i++) {
            assertThat(limiter.acquireConfirmationEmail("Eve@example.com")).isPresent();
        }

        assertThat(limiter.acquireConfirmationEmail("eve@example.com")).isEmpty();
        assertThat(limiter.acquireResetRequest("eve@example.com")).isPresent();
    }

    @Test
    @DisplayName("AC-15.6 '+' variants share a count, per mailbox and domain; a leading '+' makes no variant")
    void should_countVariantsTogether() {
        for (var address : new String[] {
            "ana+1@example.com", "ANA+2@example.com", "ana+@example.com", "ana+3+x@example.com", " ana+4@example.com "
        }) {
            assertThat(limiter.acquireConfirmationEmail(address)).isPresent();
        }

        assertThat(limiter.acquireConfirmationEmail("ana+5@example.com")).isEmpty();
        assertThat(limiter.acquireConfirmationEmail("ana@example.com")).isPresent();
        assertThat(limiter.acquireConfirmationEmail("ana+1@example.org")).isPresent();
        for (int i = 0; i < 5; i++) {
            assertThat(limiter.acquireConfirmationEmail("+ana@example.com")).isPresent();
        }
        assertThat(limiter.acquireConfirmationEmail("+bea@example.com")).isPresent();
    }

    @Test
    @DisplayName("NFR-12 the place is free again at 60:00, not at 59:59")
    void should_freeThePlaceAfterAnHour() {
        for (int i = 0; i < 5; i++) {
            limiter.acquireConfirmationEmail("eve@example.com");
        }
        clock.advance(Duration.ofMinutes(59).plusSeconds(59));
        assertThat(limiter.acquireConfirmationEmail("eve@example.com")).isEmpty();

        clock.advance(Duration.ofSeconds(1));
        assertThat(limiter.acquireConfirmationEmail("eve@example.com")).isPresent();
    }

    @Test
    @DisplayName("ADR-007 a place is only taken inside a transaction, which gives it back on rollback")
    void should_needATransaction() {
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> limiter.takePlace("eve@example.com"))
                .isInstanceOf(IllegalStateException.class);
    }
}
