package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.ConfirmationEmailLimit;
import com.example.studiobooking.accounts.PasswordSetByLink;
import com.example.studiobooking.common.security.SecurityLog;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Predicate;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * In-memory sliding-window limits for sign-in and reset requests (ADR-007, NFR-12, FR-17):
 * <ul>
 *   <li>per email: the 5th consecutive failure within 15 minutes blocks that address for 15 minutes, even for the
 *       right password; a success resets the count. Known and unknown addresses behave identically (FR-16). A
 *       password set through an emailed link ends the block and forgets the failures ({@link #forgetFailures});
 *   <li>per IP address (IPv6: per /64 network, {@link ClientNetwork}): at most {@code ipLimit} (30) sign-in attempts per 15 minutes, successful ones included;
 *   <li>per email: at most 5 password-reset requests per hour lead to an email, known address or not;
 *   <li>confirmation emails, sign-ups included: at most 5 per hour for an address without a "+", and 5 per hour
 *       shared by all "+" variants of a mailbox, so the variants can't use up the plain address's count
 *       ({@link ConfirmationEmailLimit});
 *   <li>per IP address: at most {@code ipLimit} sign-ups and as many confirmation resends per 15 minutes, each
 *       counted on its own.
 * </ul>
 * The per-email count holds for attempts made at the same moment too: {@link #reserve} takes one of the five places
 * before the password is checked, so recorded failures plus checks in progress never exceed five. A further attempt
 * waits for one of those checks to finish: it is then locked out if they failed, and goes ahead if they succeeded
 * (several devices signing in at once must all get in).
 *
 * <p>Keys are SHA-256 hashes, so raw emails and addresses are not kept even in memory. State is bounded (at most
 * {@value #MAX_KEYS} keys per kind), evicted when its window passes, and lost on restart (single instance,
 * ADR-007). Time comes from the injected Clock; only the bounded wait uses real time.
 */
@Component
class AbuseLimiter implements ConfirmationEmailLimit {

    static final int MAX_EMAIL_FAILURES = 5;
    static final Duration WINDOW = Duration.ofMinutes(15);
    static final Duration BLOCK = Duration.ofMinutes(15);
    static final int MAX_KEYS = 50_000;
    static final int MAX_RESET_REQUESTS = 5;
    static final Duration RESET_WINDOW = Duration.ofHours(1);
    static final Duration MAX_WAIT = Duration.ofSeconds(10);

    /** What {@link #reserve} answers. */
    sealed interface Reservation permits Attempt, Blocked, Busy {}

    /** The address is blocked until then. */
    record Blocked(Instant until) implements Reservation {}

    /** Every place stayed taken for the whole wait: try again shortly. */
    record Busy() implements Reservation {}

    /**
     * One password check in progress. Tell it the outcome; closing it without one (an unexpected error) gives the
     * place back without counting anything.
     */
    final class Attempt implements Reservation, AutoCloseable {

        private final String key;
        private final int generation;
        private boolean settled;

        private Attempt(String key, int generation) {
            this.key = key;
            this.generation = generation;
        }

        void succeeded() {
            settle(state -> state.failures.clear());
        }

        /** Counts the failure. The 5th within the window starts the block. */
        void failed() {
            settle(state -> {
                // The password was set while this one was being checked: it is not a failure any more.
                if (state.generation != generation) {
                    return;
                }
                var now = clock.instant();
                state.prune(now);
                state.failures.add(now);
                if (state.failures.size() >= MAX_EMAIL_FAILURES) {
                    state.failures.clear();
                    state.blockedUntil = now.plus(BLOCK);
                }
            });
        }

        @Override
        public void close() {
            settle(state -> {});
        }

        private void settle(Consumer<EmailState> outcome) {
            lock.lock();
            try {
                if (settled) {
                    return;
                }
                settled = true;
                // Present: state with a check in progress is never removed.
                var state = Objects.requireNonNull(emails.get(key));
                state.inFlight--;
                state.touched = clock.instant();
                outcome.accept(state);
                if (state.isIdle(clock.instant())) {
                    emails.remove(key);
                }
                settledSignal.signalAll();
            } finally {
                lock.unlock();
            }
        }
    }

    /** Guarded by {@link #lock}. */
    private static final class EmailState {

        private final ArrayDeque<Instant> failures = new ArrayDeque<>();
        private @Nullable Instant blockedUntil;
        private int inFlight;
        /** How often the failures were forgotten while this state lived. */
        private int generation;

        private Instant touched;

        private EmailState(Instant now) {
            this.touched = now;
        }

        private void prune(Instant now) {
            failures.removeIf(at -> !at.isAfter(now.minus(WINDOW)));
        }

        private boolean isBlocked(Instant now) {
            return blockedUntil != null && now.isBefore(blockedUntil);
        }

        private boolean isIdle(Instant now) {
            prune(now);
            return inFlight == 0 && failures.isEmpty() && !isBlocked(now);
        }
    }

    private final Clock clock;
    private final int ipLimit;
    private final int confirmationLimit;
    private final int maxKeys;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition settledSignal = lock.newCondition();
    private final Map<String, EmailState> emails = new HashMap<>();
    private final Map<String, ArrayDeque<Instant>> ips = new HashMap<>();
    private final Map<String, ArrayDeque<Instant>> resetRequests = new HashMap<>();

    private final Map<String, ArrayDeque<Instant>> confirmationRequests = new HashMap<>();

    /** Public requests limited per IP address, apart from sign-in. */
    enum IpAction {
        SIGN_UP,
        RESEND_CONFIRMATION,
        EMAIL_CHANGE
    }

    @Autowired
    AbuseLimiter(Clock clock, AbuseLimitProperties properties) {
        this(clock, properties, MAX_KEYS);
    }

    /** With a small bound, for tests. */
    AbuseLimiter(Clock clock, AbuseLimitProperties properties, int maxKeys) {
        this.clock = clock;
        this.ipLimit = properties.ipLimit();
        this.confirmationLimit = properties.confirmationLimit();
        this.maxKeys = maxKeys;
    }

    /** When this address may try again, if it is blocked now. */
    Optional<Instant> blockedUntil(String email) {
        lock.lock();
        try {
            var state = emails.get(emailKey(email));
            return state != null && state.isBlocked(clock.instant())
                    ? Optional.ofNullable(state.blockedUntil)
                    : Optional.empty();
        } finally {
            lock.unlock();
        }
    }

    /**
     * Takes a place for one password check, before the password is looked at. A blocked address gets {@link Blocked},
     * so a correct password during a block is refused too (AC-02.3).
     */
    Reservation reserve(String email) {
        var key = emailKey(email);
        var waitNanos = MAX_WAIT.toNanos();
        lock.lock();
        try {
            while (true) {
                var now = clock.instant();
                var state = emails.get(key);
                if (state == null) {
                    makeRoom(emails, s -> s.inFlight > 0, s -> s.isBlocked(now), s -> s.touched);
                    state = new EmailState(now);
                    emails.put(key, state);
                }
                if (state.isBlocked(now)) {
                    return new Blocked(Objects.requireNonNull(state.blockedUntil));
                }
                state.prune(now);
                if (state.failures.size() + state.inFlight < MAX_EMAIL_FAILURES) {
                    state.inFlight++;
                    state.touched = now;
                    return new Attempt(key, state.generation);
                }
                // Recorded failures alone never reach five (the fifth starts the block), so checks are in progress.
                if (waitNanos <= 0) {
                    return new Busy();
                }
                try {
                    waitNanos = settledSignal.awaitNanos(waitNanos);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return new Busy();
                }
            }
        } finally {
            lock.unlock();
        }
    }

    /**
     * A password set through an emailed link ends the address's block and forgets its failures, including those of
     * checks that are still running (FR-17). Those keep their places, so no more than five run at once. The per-IP
     * count and the hourly reset requests stay.
     */
    void forgetFailures(String email) {
        var key = emailKey(email);
        lock.lock();
        try {
            var state = emails.get(key);
            if (state == null) {
                return;
            }
            state.failures.clear();
            state.blockedUntil = null;
            state.generation++;
            if (state.inFlight == 0) {
                emails.remove(key);
            }
            settledSignal.signalAll();
        } finally {
            lock.unlock();
        }
    }

    /** After commit only: a password change that is rolled back lifts nothing. */
    @TransactionalEventListener
    void onPasswordSetByLink(PasswordSetByLink event) {
        forgetFailures(event.email());
    }

    /**
     * Counts a sign-in attempt from this address, unless it is over its limit. Returns when the oldest attempt in
     * the window ends (the earliest time another attempt is allowed) if the limit is reached.
     */
    Optional<Instant> acquireIp(String ip) {
        return acquireIpPlace(ipKey(ip));
    }

    /** The same limit and window as sign-in, counted apart for each action. */
    Optional<Instant> acquireIp(IpAction action, String ip) {
        return acquireIpPlace(hash(action.name() + "|" + ClientNetwork.of(ip)));
    }

    private Optional<Instant> acquireIpPlace(String key) {
        lock.lock();
        try {
            var now = clock.instant();
            var window = ips.get(key);
            if (window == null) {
                makeRoom(ips, w -> false, w -> isOverLimit(w, now), ArrayDeque::getLast);
                window = new ArrayDeque<>();
                ips.put(key, window);
            }
            window.removeIf(at -> !at.isAfter(now.minus(WINDOW)));
            if (window.size() >= ipLimit) {
                return Optional.of(Objects.requireNonNull(window.peekFirst()).plus(WINDOW));
            }
            window.add(now);
            return Optional.empty();
        } finally {
            lock.unlock();
        }
    }

    /**
     * Takes one of the address's five reset requests for this hour, in one step, so requests at the same moment can't
     * outrun the count. Returns the place taken, for {@link #releaseResetRequest} if the request comes to nothing.
     * Empty: over the limit, send nothing (the caller still answers as usual).
     */
    Optional<Instant> acquireResetRequest(String email) {
        return acquireHourly(resetRequests, resetKey(email), MAX_RESET_REQUESTS);
    }

    /** Gives a place back: the request was dropped or failed, so it must not count towards the five. */
    void releaseResetRequest(String email, Instant place) {
        releaseHourly(resetRequests, resetKey(email), place);
    }

    /**
     * Takes a place for one confirmation email, or one that confirms a new address, and gives it back if the caller's transaction is rolled back, so a
     * sign-up that fails, or runs again after losing a race, counts once.
     */
    @Override
    public boolean takePlace(String email) {
        return takeHourlyPlace(confirmationKey(email), "confirmation-email");
    }

    @Override
    public boolean takeChangePlace(String email) {
        return takeHourlyPlace(changeKey(email), "email-change-email");
    }

    private boolean takeHourlyPlace(String key, String event) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            throw new IllegalStateException("A place is taken inside the transaction that queues the email");
        }
        var place = acquireHourly(confirmationRequests, key, confirmationLimit).orElse(null);
        if (place == null) {
            SecurityLog.overLimit(event);
            return false;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) {
                    releaseHourly(confirmationRequests, key, place);
                }
            }
        });
        return true;
    }

    /** As {@link #acquireResetRequest}, for confirmation emails (NFR-12). */
    Optional<Instant> acquireConfirmationEmail(String email) {
        return acquireHourly(confirmationRequests, confirmationKey(email), confirmationLimit);
    }

    void releaseConfirmationEmail(String email, Instant place) {
        releaseHourly(confirmationRequests, confirmationKey(email), place);
    }

    private Optional<Instant> acquireHourly(Map<String, ArrayDeque<Instant>> requests, String key, int limit) {
        lock.lock();
        try {
            var now = clock.instant();
            var window = requests.get(key);
            if (window == null) {
                makeRoom(
                        requests,
                        w -> false,
                        w -> countSince(w, now.minus(RESET_WINDOW)) >= limit,
                        ArrayDeque::getLast);
                window = new ArrayDeque<>();
                requests.put(key, window);
            }
            window.removeIf(at -> !at.isAfter(now.minus(RESET_WINDOW)));
            if (window.size() >= limit) {
                return Optional.empty();
            }
            window.add(now);
            return Optional.of(now);
        } finally {
            lock.unlock();
        }
    }

    private void releaseHourly(Map<String, ArrayDeque<Instant>> requests, String key, Instant place) {
        lock.lock();
        try {
            var window = requests.get(key);
            if (window != null) {
                window.removeLastOccurrence(place);
                if (window.isEmpty()) {
                    requests.remove(key);
                }
            }
        } finally {
            lock.unlock();
        }
    }

    /** Drops state whose window has passed, once a minute (and on demand when a map is full). */
    @Scheduled(fixedRateString = "PT1M")
    void evictExpired() {
        lock.lock();
        try {
            var now = clock.instant();
            emails.values().removeIf(state -> state.isIdle(now));
            ips.values().removeIf(window -> countSince(window, now.minus(WINDOW)) == 0);
            resetRequests.values().removeIf(window -> countSince(window, now.minus(RESET_WINDOW)) == 0);
            confirmationRequests.values().removeIf(window -> countSince(window, now.minus(RESET_WINDOW)) == 0);
        } finally {
            lock.unlock();
        }
    }

    int trackedKeys() {
        lock.lock();
        try {
            return emails.size() + ips.size() + resetRequests.size() + confirmationRequests.size();
        } finally {
            lock.unlock();
        }
    }

    private boolean isOverLimit(ArrayDeque<Instant> window, Instant now) {
        return countSince(window, now.minus(WINDOW)) >= ipLimit;
    }

    private static long countSince(ArrayDeque<Instant> window, Instant since) {
        return window.stream().filter(at -> at.isAfter(since)).count();
    }

    /**
     * At the bound: drop expired state, then a tenth of the rest, those that are not blocking anyone first and the
     * longest untouched first within each group. So flooding the limiter with new keys doesn't lift a block while
     * anything else can go. Entries with a check in progress stay.
     */
    private <T> void makeRoom(
            Map<String, T> map, Predicate<T> inUse, Predicate<T> blocking, Function<T, Instant> lastUsed) {
        if (map.size() < maxKeys) {
            return;
        }
        evictExpired();
        if (map.size() < maxKeys) {
            return;
        }
        Comparator<Map.Entry<String, T>> order = Comparator.<Map.Entry<String, T>, Boolean>comparing(
                        entry -> blocking.test(entry.getValue()))
                .thenComparing(entry -> lastUsed.apply(entry.getValue()));
        var victims = map.entrySet().stream()
                .filter(entry -> !inUse.test(entry.getValue()))
                .sorted(order)
                .limit(Math.max(1, maxKeys / 10))
                .map(Map.Entry::getKey)
                .toList();
        victims.forEach(map::remove);
    }

    private static String emailKey(String email) {
        return hash("email|" + email.strip().toLowerCase(Locale.ROOT));
    }

    private static String resetKey(String email) {
        return hash("reset|" + email.strip().toLowerCase(Locale.ROOT));
    }

    /**
     * The address itself; for a "+" variant, the mailbox without the part from the first "+" to the "@", marked as the
     * shared count. A "+" at the very start makes no variant.
     */
    private static String confirmationKey(String email) {
        var address = email.strip().toLowerCase(Locale.ROOT);
        var at = address.lastIndexOf('@');
        var plus = address.indexOf('+');
        return plus > 0 && plus < at
                ? hash("confirm-variants|" + address.substring(0, plus) + address.substring(at))
                : hash("confirm|" + address);
    }

    /** As {@link #confirmationKey}, counted apart from it. */
    private static String changeKey(String email) {
        return hash("change|" + confirmationKey(email));
    }

    private static String ipKey(String ip) {
        return hash("ip|" + ClientNetwork.of(ip));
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
