package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.PasswordResets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** The hand-over to the background thread (FR-20, NFR-12). No Spring context. */
class PasswordResetRequestsTest {

    private final AbuseLimiter limiter = mock(AbuseLimiter.class);
    private final PasswordResets resets = mock(PasswordResets.class);

    @Test
    @DisplayName("NFR-12 a request over the limit is dropped without any lookup")
    void should_dropRequestsOverTheLimit() throws Exception {
        var requests = new PasswordResetRequests(limiter, resets);
        when(limiter.acquireResetRequest("mira@example.com")).thenReturn(false);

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
                .thenReturn(true);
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
    @DisplayName("FR-20 a shutdown finishes what was accepted")
    void should_finishQueuedRequestsOnShutdown() {
        var requests = new PasswordResetRequests(limiter, resets);
        when(limiter.acquireResetRequest("mira@example.com")).thenReturn(true);
        doThrow(new IllegalStateException("boom")).when(resets).sendResetLink("mira@example.com");

        requests.accept("mira@example.com");
        requests.shutdown();

        verify(resets).sendResetLink("mira@example.com");
    }
}
