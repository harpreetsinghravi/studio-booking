package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.PasswordResets;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** The hand-over to the background thread (FR-20, NFR-12). No Spring context. */
class PasswordResetRequestsTest {

    private static final Instant PLACE = Instant.parse("2027-01-04T09:00:00Z");

    private final AbuseLimiter limiter = mock(AbuseLimiter.class);
    private final PasswordResets resets = mock(PasswordResets.class);

    @Test
    @DisplayName("NFR-12 a request over the limit is dropped without any lookup")
    void should_dropRequestsOverTheLimit() throws Exception {
        var requests = new PasswordResetRequests(limiter, resets);
        when(limiter.acquireResetRequest("mira@example.com")).thenReturn(Optional.empty());

        requests.accept("mira@example.com");
        requests.whenIdle().get(5, TimeUnit.SECONDS);

        verify(resets, never()).sendResetLink("mira@example.com");
        requests.shutdown();
    }

    @Test
    @DisplayName("AC-06.1 accepting returns at once; a failing or slow lookup never stops later requests")
    void should_workRequestsOffInTheBackground() throws Exception {
        var requests = new PasswordResetRequests(limiter, resets, 1);
        when(limiter.acquireResetRequest(org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(Optional.of(PLACE));
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        doAnswer(call -> {
                    started.countDown();
                    release.await(10, TimeUnit.SECONDS);
                    throw new IllegalStateException("boom");
                })
                .when(resets)
                .sendResetLink("slow@example.com");

        requests.accept("slow@example.com");
        assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
        requests.accept("queued@example.com");
        requests.accept("overflow@example.com"); // the queue holds one: dropped, not an error
        release.countDown();

        verify(resets, org.mockito.Mockito.timeout(5000)).sendResetLink("queued@example.com");
        requests.whenIdle().get(5, TimeUnit.SECONDS);
        verify(resets, never()).sendResetLink("overflow@example.com");
        requests.shutdown();
    }

    @Test
    @DisplayName("NFR-12 a request the queue refuses gives its place in the hourly limit back")
    void should_giveThePlaceBackWhenTheQueueIsFull() throws Exception {
        var limit = new AbuseLimiter(Clock.systemUTC(), new AbuseLimitProperties(30, 5));
        var requests = new PasswordResetRequests(limit, resets, 2);
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        doAnswer(call -> {
                    started.countDown();
                    release.await(10, TimeUnit.SECONDS);
                    return null;
                })
                .when(resets)
                .sendResetLink("slow@example.com");
        requests.accept("slow@example.com");
        assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
        requests.accept("first@example.com");
        requests.accept("queued@example.com"); // the queue is now full

        for (int i = 0; i < 10; i++) {
            requests.accept("mira@example.com");
        }
        release.countDown();
        // The queue has room again only once the queued request has been taken.
        verify(resets, org.mockito.Mockito.timeout(5000)).sendResetLink("queued@example.com");
        requests.whenIdle().get(5, TimeUnit.SECONDS);
        for (int i = 0; i < 6; i++) {
            requests.accept("mira@example.com");
            requests.whenIdle().get(5, TimeUnit.SECONDS);
        }

        verify(resets, times(5)).sendResetLink("mira@example.com");
        requests.shutdown();
    }

    @Test
    @DisplayName("NFR-12 a request that fails gives its place back; the five that succeed are the limit")
    void should_giveThePlaceBackWhenSendingFails() throws Exception {
        var limit = new AbuseLimiter(Clock.systemUTC(), new AbuseLimitProperties(30, 5));
        var requests = new PasswordResetRequests(limit, resets);
        var calls = new AtomicInteger();
        doAnswer(call -> {
                    if (calls.incrementAndGet() <= 7) {
                        throw new IllegalStateException("boom");
                    }
                    return null;
                })
                .when(resets)
                .sendResetLink("mira@example.com");

        for (int i = 0; i < 14; i++) {
            requests.accept("mira@example.com");
            requests.whenIdle().get(5, TimeUnit.SECONDS);
        }

        assertThat(calls).hasValue(7 + 5);
        requests.shutdown();
    }

    @Test
    @DisplayName("FR-20 a shutdown finishes what was accepted")
    void should_finishQueuedRequestsOnShutdown() {
        var requests = new PasswordResetRequests(limiter, resets);
        when(limiter.acquireResetRequest("mira@example.com")).thenReturn(Optional.of(PLACE));
        doThrow(new IllegalStateException("boom")).when(resets).sendResetLink("mira@example.com");

        requests.accept("mira@example.com");
        requests.shutdown();

        verify(resets).sendResetLink("mira@example.com");
    }
}
