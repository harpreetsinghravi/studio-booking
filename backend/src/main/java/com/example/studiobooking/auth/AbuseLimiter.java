package com.example.studiobooking.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.jspecify.annotations.Nullable;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * In-memory sliding-window limits for sign-in (ADR-007, NFR-12, FR-17):
 * <ul>
 *   <li>per email: the 5th consecutive failure within 15 minutes blocks that address for 15 minutes, even for the
 *       right password; a success resets the count. Known and unknown addresses behave identically (FR-16);
 *   <li>per IP address: at most {@code ipLimit} (30) sign-in attempts per 15 minutes, successful ones included.
 * </ul>
 * Keys are SHA-256 hashes, so raw emails and addresses are not kept even in memory. State is bounded (at most
 * {@value #MAX_KEYS} keys per kind), evicted when its window passes, and lost on restart (single instance,
 * ADR-007). Time comes from the injected Clock.
 */
@Component
class AbuseLimiter {

    static final int MAX_EMAIL_FAILURES = 5;
    static final Duration WINDOW = Duration.ofMinutes(15);
    static final Duration BLOCK = Duration.ofMinutes(15);
    static final int MAX_KEYS = 50_000;

    private record EmailState(
            ArrayDeque<Instant> failures, @Nullable Instant blockedUntil) {}

    private final Clock clock;
    private final int ipLimit;
    private final Map<String, EmailState> emails = new ConcurrentHashMap<>();
    private final Map<String, ArrayDeque<Instant>> ips = new ConcurrentHashMap<>();

    AbuseLimiter(Clock clock, AbuseLimitProperties properties) {
        this.clock = clock;
        this.ipLimit = properties.ipLimit();
    }

    /** When this address may try again, if it is blocked now. Checked before the password. */
    Optional<Instant> blockedUntil(String email) {
        var state = emails.get(emailKey(email));
        var now = clock.instant();
        if (state != null && state.blockedUntil() != null && now.isBefore(state.blockedUntil())) {
            return Optional.of(state.blockedUntil());
        }
        return Optional.empty();
    }

    /** Counts a failed sign-in. The 5th within the window starts the block. */
    void recordFailure(String email) {
        var now = clock.instant();
        makeRoom(emails);
        emails.compute(emailKey(email), (key, state) -> {
            var failures = new ArrayDeque<Instant>();
            if (state != null) {
                state.failures().stream()
                        .filter(at -> at.isAfter(now.minus(WINDOW)))
                        .forEach(failures::add);
            }
            failures.add(now);
            if (failures.size() >= MAX_EMAIL_FAILURES) {
                return new EmailState(new ArrayDeque<>(), now.plus(BLOCK));
            }
            var blocked = state == null ? null : state.blockedUntil();
            return new EmailState(failures, blocked);
        });
    }

    void recordSuccess(String email) {
        emails.remove(emailKey(email));
    }

    /**
     * Counts a sign-in attempt from this address, unless it is over its limit. Returns when the oldest attempt in
     * the window ends (the earliest time another attempt is allowed) if the limit is reached.
     */
    Optional<Instant> acquireIp(String ip) {
        var now = clock.instant();
        makeRoom(ips);
        var retryAt = new Instant[1];
        ips.compute(ipKey(ip), (key, attempts) -> {
            var window = new ArrayDeque<Instant>();
            if (attempts != null) {
                attempts.stream().filter(at -> at.isAfter(now.minus(WINDOW))).forEach(window::add);
            }
            if (window.size() >= ipLimit) {
                retryAt[0] = Objects.requireNonNull(window.peekFirst()).plus(WINDOW);
            } else {
                window.add(now);
            }
            return window;
        });
        return Optional.ofNullable(retryAt[0]);
    }

    /** Drops state whose window has passed, once a minute (and on demand when a map is full). */
    @Scheduled(fixedRateString = "PT1M")
    void evictExpired() {
        var now = clock.instant();
        emails.entrySet().removeIf(entry -> isExpired(entry.getValue(), now));
        ips.entrySet().removeIf(entry -> entry.getValue().stream().noneMatch(at -> at.isAfter(now.minus(WINDOW))));
    }

    int trackedKeys() {
        return emails.size() + ips.size();
    }

    private static boolean isExpired(EmailState state, Instant now) {
        var blocked = state.blockedUntil() != null && now.isBefore(state.blockedUntil());
        return !blocked && state.failures().stream().noneMatch(at -> at.isAfter(now.minus(WINDOW)));
    }

    /** At the bound, drop expired state first, then the oldest entries, so memory can't grow without limit. */
    private <T> void makeRoom(Map<String, T> map) {
        if (map.size() < MAX_KEYS) {
            return;
        }
        evictExpired();
        if (map.size() >= MAX_KEYS) {
            var keys = new ArrayList<>(map.keySet());
            keys.stream().limit(MAX_KEYS / 10).forEach(map::remove);
        }
    }

    private static String emailKey(String email) {
        return hash("email|" + email.strip().toLowerCase(Locale.ROOT));
    }

    private static String ipKey(String ip) {
        return hash("ip|" + ip);
    }

    private static String hash(String value) {
        try {
            return HexFormat.of()
                    .formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available", e);
        }
    }
}
