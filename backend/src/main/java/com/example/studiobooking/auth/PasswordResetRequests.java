package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.PasswordResets;
import com.example.studiobooking.common.web.CorrelationIdFilter;
import jakarta.annotation.PreDestroy;
import java.time.Instant;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Accepts reset requests and works them off on one background thread (FR-20). The request thread does the same work
 * for every address (the hourly limit, then a hand-over), so neither the answer nor its timing says whether an
 * account exists or in what state it is. The queue is bounded; a request that doesn't fit, or is still queued when
 * the process dies, is lost and the person asks again. A request that is refused by the queue or fails gives its
 * place in the hourly limit back, for known and unknown addresses alike.
 *
 * <p>Not a Spring {@code Executor} bean on purpose: one would replace Boot's application task executor.
 */
@Component
class PasswordResetRequests {

    static final int QUEUE_CAPACITY = 500;

    private static final Logger log = LoggerFactory.getLogger(PasswordResetRequests.class);

    private final AbuseLimiter limiter;
    private final PasswordResets resets;
    private final ThreadPoolExecutor worker;

    @Autowired
    PasswordResetRequests(AbuseLimiter limiter, PasswordResets resets) {
        this(limiter, resets, QUEUE_CAPACITY);
    }

    /** With a small queue, for tests. */
    PasswordResetRequests(AbuseLimiter limiter, PasswordResets resets, int capacity) {
        this.limiter = limiter;
        this.resets = resets;
        this.worker = new ThreadPoolExecutor(
                1,
                1,
                0,
                TimeUnit.MILLISECONDS,
                new ArrayBlockingQueue<>(capacity),
                Thread.ofPlatform().name("password-reset").daemon().factory());
    }

    void accept(String email) {
        var place = limiter.acquireResetRequest(email).orElse(null);
        if (place == null) {
            return;
        }
        var correlationId = MDC.get(CorrelationIdFilter.MDC_KEY);
        try {
            worker.execute(() -> send(email, place, correlationId));
        } catch (RejectedExecutionException e) {
            limiter.releaseResetRequest(email, place);
            log.warn("password-reset request dropped: the queue is full");
        }
    }

    /** One request never stops the next. The log line names the kind of failure only (NFR-16). */
    private void send(String email, Instant place, @Nullable String correlationId) {
        if (correlationId != null) {
            MDC.put(CorrelationIdFilter.MDC_KEY, correlationId);
        }
        try {
            resets.sendResetLink(email);
        } catch (RuntimeException e) {
            limiter.releaseResetRequest(email, place);
            log.error("password-reset request failed error={}", e.getClass().getSimpleName());
        } finally {
            MDC.remove(CorrelationIdFilter.MDC_KEY);
        }
    }

    /** Completes when everything accepted so far has been worked off. For tests. */
    CompletableFuture<Void> whenIdle() {
        return CompletableFuture.runAsync(() -> {}, worker);
    }

    /** Lets queued requests finish on a graceful shutdown (the web server has stopped accepting by then). */
    @PreDestroy
    void shutdown() {
        worker.shutdown();
        try {
            if (!worker.awaitTermination(5, TimeUnit.SECONDS)) {
                log.warn(
                        "password-reset requests left unsent at shutdown: {}",
                        worker.getQueue().size());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
