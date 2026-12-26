package com.example.studiobooking.support;

import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Forces the order of concurrent requests: a transaction of the test holds something, the requests are started one at
 * a time, each only when the one before is seen waiting in PostgreSQL, and then the holder commits. Waiters are
 * served in the order they came.
 */
public final class LockWaits {

    private final JdbcClient jdbc;
    private final TransactionTemplate tx;

    public LockWaits(JdbcClient jdbc, TransactionTemplate tx) {
        this.jdbc = jdbc;
        this.tx = tx;
    }

    /** Runs {@code hold} in a transaction, then the requests behind it, and commits. Returns their results. */
    public <T> List<T> behind(Runnable hold, List<Supplier<T>> requests) throws Exception {
        return behind(hold, requests, () -> {});
    }

    /** As above; {@code then} runs in the holding transaction once every request waits, and commits with it. */
    public <T> List<T> behind(Runnable hold, List<Supplier<T>> requests, Runnable then) throws Exception {
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(requests.size() + 1)) {
            var holder = pool.submit(() -> tx.executeWithoutResult(status -> {
                hold.run();
                held.countDown();
                pause(release);
                then.run();
            }));
            if (!held.await(10, TimeUnit.SECONDS)) {
                release.countDown();
                holder.get();
                throw new IllegalStateException("nothing was held");
            }
            var results = new java.util.ArrayList<java.util.concurrent.Future<T>>();
            try {
                for (var request : requests) {
                    results.add(pool.submit(request::get));
                    var waiting = results.size();
                    await().atMost(Duration.ofMillis(2500))
                            .pollInterval(Duration.ofMillis(10))
                            .until(() -> waiting() >= waiting);
                }
            } finally {
                release.countDown();
            }
            holder.get();
            var answers = new java.util.ArrayList<T>();
            for (var result : results) {
                answers.add(result.get(20, TimeUnit.SECONDS));
            }
            return answers;
        }
    }

    /** Holds the row of the account with this address while the requests queue for it. */
    public <T> List<T> behindRowOf(String email, List<Supplier<T>> requests) throws Exception {
        return behind(
                () -> jdbc.sql("select id from accounts where email = :email for update")
                        .param("email", email)
                        .query(UUID.class)
                        .single(),
                requests);
    }

    /** Starts the requests at the same moment, in no forced order. */
    public static <T> List<T> together(List<Supplier<T>> requests) throws Exception {
        var go = new CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(requests.size())) {
            var results = requests.stream()
                    .map(request -> pool.submit(() -> {
                        go.await();
                        return request.get();
                    }))
                    .toList();
            go.countDown();
            var answers = new java.util.ArrayList<T>();
            for (var result : results) {
                answers.add(result.get(30, TimeUnit.SECONDS));
            }
            return answers;
        }
    }

    private long waiting() {
        return tx.execute(status -> jdbc.sql("""
                        select count(*) from pg_stat_activity
                        where wait_event_type = 'Lock' and datname = current_database()""").query(Long.class).single());
    }

    private static void pause(CountDownLatch latch) {
        try {
            latch.await(20, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
