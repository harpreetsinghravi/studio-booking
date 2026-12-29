package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.privacy.DailyRunTrigger;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.IntStream;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.RepetitionInfo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * NFR-04, version 3: 200 operations from 30 customers and 2 staff on one class, in parallel, in each of 20 runs: book,
 * cancel, join (each own and by staff), leave, capacity changes, and the promotions they cause. Mid-run the clock passes the
 * cut-off and the closure job runs, twice; in every other run the class is cancelled. A reader checks the invariants
 * on consistent snapshots while they run. Four of the customers close their accounts on the way, one booked and one
 * waiting at the start among them; what their other requests get after that is 401. Two more are due to be deleted for
 * inactivity, and the daily run comes by twice while others book for them: whoever is booked first stays, and nothing
 * names whoever goes. The seed of a run is logged; the
 * operations of a seed are the same, their interleaving is not.
 */
@IntegrationTest
class MixedOperationsConcurrencyIT {

    private static final Logger log = LoggerFactory.getLogger(MixedOperationsConcurrencyIT.class);

    private static final int CAPACITY = 6;
    private static final int CUSTOMERS = 30;
    private static final int OPERATIONS = 200;
    private static final int SNAPSHOTS = 20;
    private static final Set<Integer> RULE_ANSWERS = Set.of(200, 201, 204, 409, 412, 422);

    /** One row of counts that are all zero, or the invariant that isn't. Read by one statement: one moment. */
    private static final String VIOLATIONS = """
            select concat_ws(' ',
              case when c.confirmed_count > c.capacity then 'overbooked' end,
              case when c.confirmed_count <> (select count(*) from bookings b
                     where b.class_id = c.id and b.status = 'CONFIRMED') then 'confirmed-count' end,
              case when exists (select 1 from bookings where status = 'CONFIRMED' and customer_id is null)
                     or exists (select 1 from waitlist_entries where status = 'WAITING' and customer_id is null)
                     then 'held-by-nobody' end,
              case when c.waiting_count <> (select count(*) from waitlist_entries w
                     where w.class_id = c.id and w.status = 'WAITING') then 'waiting-count' end,
              case when :beforeCutoff and c.confirmed_count < c.capacity and c.waiting_count > 0
                     then 'free-seat-and-waiting' end,
              case when c.status = 'CANCELLED' and (exists (select 1 from bookings where status = 'CONFIRMED')
                     or exists (select 1 from waitlist_entries where status = 'WAITING')) then 'alive-on-cancelled' end,
              case when exists (select 1 from bookings where source = 'PROMOTION'
                     and booked_at >= c.start_at - interval '2 hours') then 'promoted-after-cut-off' end,
              case when exists (select 1 from bookings b join waitlist_entries w
                     on w.class_id = b.class_id and w.customer_id = b.customer_id
                     where b.status = 'CONFIRMED' and w.status = 'WAITING') then 'booked-and-waiting' end,
              case when exists (select 1 from bookings where status = 'CONFIRMED'
                     group by class_id, customer_id having count(*) > 1) then 'two-seats' end,
              case when exists (select 1 from waitlist_entries p join waitlist_entries w
                     on w.class_id = p.class_id and w.queue_no < p.queue_no
                     where p.status = 'PROMOTED' and w.status = 'WAITING') then 'queue-jumped' end,
              case when (select count(*) from waitlist_entries where status = 'PROMOTED')
                     <> (select count(*) from bookings where source = 'PROMOTION') then 'promotion-lost' end,
              case when (select count(*) from email_outbox where template = 'SEAT_PROMOTED')
                     <> (select count(*) from bookings where source = 'PROMOTION') then 'promotion-email' end)
            from classes c""";

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    DataSource dataSource;

    /** Each ended entry or booking was told of it exactly once. */
    private static final String EMAILS = """
            select concat_ws(' ',
              case when (select count(*) from email_outbox where template = 'WAITLIST_CLOSED')
                     <> (select count(*) from waitlist_entries where status = 'NOT_PROMOTED'
                           and ended_by = '00000000-0000-0000-0000-000000000000') then 'no-seat-email' end,
              case when (select count(*) from email_outbox where template = 'BOOKING_CONFIRMED')
                     <> (select count(*) from bookings where source <> 'PROMOTION') then 'confirmation-email' end,
              case when (select count(*) from email_outbox where template = 'CLASS_CANCELLED')
                     <> (select count(*) from bookings where status = 'CANCELLED_BY_STUDIO')
                      + (select count(*) from waitlist_entries where status = 'CANCELLED_BY_STUDIO')
                     then 'class-cancelled-email' end)""";

    @Autowired
    WaitlistClosure closure;

    @Autowired
    PasswordEncoder encoder;

    @Autowired
    ApplicationContext context;

    @RepeatedTest(20)
    @DisplayName("NFR-04 mixed operations keep every invariant, during the run and at its end")
    void should_keepTheInvariants(RepetitionInfo run) throws Exception {
        var seed = 20270104L + run.getCurrentRepetition();
        log.info("MixedOperationsConcurrencyIT seed={}", seed);
        var random = new Random(seed);
        accounts.reset();
        var app = new BookingFixture(mvc, clock, jdbc, tx);
        tx.executeWithoutResult(status -> classes.clear());
        // Two seconds short of the cut-off: the sessions of requests already under way stay good across the step.
        app.now("2027-01-16T07:59:59");
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var olu = accounts.active("olu@example.com", "Olu Adeyemi", Role.ADMIN);
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", CAPACITY);
        List<UUID> customers = tx.execute(status -> IntStream.range(0, CUSTOMERS)
                .mapToObj(i -> classes.customerWhoNeverSignsIn())
                .toList());
        // Closing asks for the password, so these four have one.
        var leaving =
                List.of(customers.get(0), customers.get(CAPACITY + 1), customers.get(17), customers.get(CUSTOMERS - 1));
        var hash = encoder.encode(TestAccounts.PASSWORD);
        tx.executeWithoutResult(
                status -> leaving.forEach(id -> jdbc.sql("update accounts set password_hash = :hash where id = :id")
                        .param("hash", hash)
                        .param("id", id)
                        .update()));

        // Long unused and warned: to the daily run they are due, until somebody books them.
        var unused = List.of(customers.get(20), customers.get(CAPACITY + 2));
        tx.executeWithoutResult(status -> {
            jdbc.sql("update accounts set email_confirmed_at = '2024-01-01', last_sign_in_at = null,"
                            + " last_booking_at = null, inactivity_warned_at = '2026-12-01',"
                            + " deletion_due_at = '2026-12-31' where id in (:ids)")
                    .param("ids", unused)
                    .update();
        });

        var operations = new ArrayList<Callable<Optional<BookingFixture.Answer>>>();
        for (int i = 0; i < OPERATIONS; i++) {
            var customer = customers.get(random.nextInt(CUSTOMERS));
            var staff = random.nextBoolean() ? mira : olu;
            var roll = random.nextInt(100);
            var capacity = CAPACITY - 2 + random.nextInt(5);
            operations.add(
                    roll % 10 == 9
                            ? () -> Optional.of(app.resize(staff, pots, capacity))
                            : roll % 10 == 8
                                    ? () -> Optional.of(app.bookFor(staff, pots, customer))
                                    : roll % 10 == 7
                                            ? () -> Optional.of(app.waitlistFor(staff, pots, customer))
                                            : switch (roll / 20) {
                                                case 0 -> () -> Optional.of(app.book(customer, pots));
                                                case 1 -> () -> Optional.of(app.join(customer, pots));
                                                case 2 ->
                                                    () -> held(pots, customer).map(id -> app.cancel(customer, id));
                                                case 3 ->
                                                    () -> anyHeld(pots, roll).map(id -> app.cancelFor(staff, id));
                                                default ->
                                                    () -> place(pots, customer).map(id -> app.leave(customer, id));
                                            });
        }

        var pastCutoff = new AtomicBoolean();
        Callable<Optional<BookingFixture.Answer>> cross = () -> {
            pastCutoff.set(true);
            app.now("2027-01-16T08:00:01");
            closure.closeDue();
            return Optional.empty();
        };
        operations.add(OPERATIONS / 2, cross);
        operations.add(OPERATIONS * 3 / 4, () -> {
            closure.closeDue();
            return Optional.empty();
        });
        for (var at : new int[] {random.nextInt(OPERATIONS / 3), random.nextInt(OPERATIONS)}) {
            operations.add(at, () -> {
                DailyRunTrigger.run(context);
                return Optional.empty();
            });
        }
        var closures = new ArrayList<BookingFixture.Answer>();
        for (var customer : leaving) {
            operations.add(random.nextInt(OPERATIONS), () -> {
                var answer = app.close(customer);
                synchronized (closures) {
                    closures.add(answer);
                }
                return Optional.empty();
            });
        }
        var cancelled = run.getCurrentRepetition() % 2 == 0;
        if (cancelled) {
            operations.add(
                    OPERATIONS / 3 + random.nextInt(OPERATIONS / 2), () -> Optional.of(app.cancelClass(mira, pots)));
        }

        // The class starts full with a queue, so that the first cancellations already promote.
        customers.subList(0, CAPACITY).forEach(customer -> app.book(customer, pots));
        customers.subList(CAPACITY, CAPACITY + 8).forEach(customer -> app.join(customer, pots));

        var reader = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        reader.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        reader.setReadOnly(true);
        var running = new AtomicBoolean(true);
        var broken = new ArrayList<String>();
        var snapshots = 0;
        var answers = new ArrayList<BookingFixture.Answer>();
        try (var pool = Executors.newFixedThreadPool(8)) {
            var results = operations.stream().map(pool::submit).toList();
            var watcher = Executors.newSingleThreadExecutor();
            var watched = watcher.submit(() -> {
                var taken = 0;
                while (running.get() || taken < SNAPSHOTS) {
                    var found = reader.execute(status -> {
                        // Takes the snapshot first: a flag still unset after it means the clock had not stepped.
                        jdbc.sql("select count(*) from classes")
                                .query(Long.class)
                                .single();
                        return jdbc.sql(VIOLATIONS)
                                .param("beforeCutoff", !pastCutoff.get())
                                .query(String.class)
                                .single();
                    });
                    if (!found.isEmpty()) {
                        broken.add(found);
                    }
                    taken++;
                }
                return taken;
            });
            try {
                for (var result : results) {
                    result.get(60, TimeUnit.SECONDS).ifPresent(answers::add);
                }
            } finally {
                running.set(false);
                snapshots = watched.get(60, TimeUnit.SECONDS);
                watcher.shutdown();
            }
        }

        DailyRunTrigger.run(context);
        // Due to be deleted until somebody booked them: gone, or booked and no longer warned. Never gone once booked,
        // and nothing is left that names one who went.
        var stayed = tx.execute(status -> jdbc.sql("select id from accounts where id in (:ids)")
                .param("ids", unused)
                .query(UUID.class)
                .list());
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from accounts where id in (:ids)"
                                + " and (deletion_due_at is not null or last_booking_at is null)")
                        .param("ids", unused)
                        .query(Long.class)
                        .single()))
                .as("seed %s: whoever stayed was booked", seed)
                .isZero();
        var gone = unused.stream().filter(id -> !stayed.contains(id)).toList();
        assertThat(snapshots).isGreaterThanOrEqualTo(SNAPSHOTS);
        assertThat(broken).as("seed %s", seed).isEmpty();
        closure.closeDue();
        assertThat(tx.<String>execute(status -> jdbc.sql(VIOLATIONS)
                        .param("beforeCutoff", false)
                        .query(String.class)
                        .single()))
                .as("seed %s, at the end", seed)
                .isEmpty();
        assertThat(tx.<String>execute(
                        status -> jdbc.sql(EMAILS).query(String.class).single()))
                .as("seed %s, the emails", seed)
                .isEmpty();
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from waitlist_entries where status = 'WAITING'")
                        .query(Long.class)
                        .single()))
                .as("seed %s: the job left nobody waiting", seed)
                .isZero();
        assertThat(tx.<String>execute(status -> jdbc.sql("select status from classes")
                        .query(String.class)
                        .single()))
                .isEqualTo(cancelled ? "CANCELLED" : "SCHEDULED");
        assertThat(tx.<String>execute(
                        status -> jdbc.sql("select last_error from job_runs" + " where job_name = 'waitlist-closure'")
                                .query((row, index) -> String.valueOf(row.getString(1)))
                                .single()))
                .as("seed %s: no run of the job failed", seed)
                .isEqualTo("null");
        // After the invariants: a fault shows as what it breaks, not only as the status codes it leads to.
        // A 401 is right only once somebody has closed: the session of a closed account has ended.
        assertThat(answers)
                .as("seed %s", seed)
                .allSatisfy(answer -> assertThat(answer.status())
                        .as(answer.body())
                        .satisfiesAnyOf(
                                status -> assertThat(status).isIn(RULE_ANSWERS),
                                status -> assertThat(status).isEqualTo(401)));
        assertThat(closures)
                .as("seed %s: every closure went through", seed)
                .hasSize(leaving.size())
                .allSatisfy(
                        answer -> assertThat(answer.status()).as(answer.body()).isEqualTo(204));
        assertThat(tx.<Long>execute(status -> jdbc.sql("select (select count(*) from accounts where id in (:ids))"
                                + " + (select count(*) from bookings where customer_id in (:ids)"
                                + "      or created_by in (:ids) or updated_by in (:ids) or cancelled_by in (:ids))"
                                + " + (select count(*) from waitlist_entries where customer_id in (:ids)"
                                + "      or created_by in (:ids) or updated_by in (:ids) or ended_by in (:ids))"
                                + " + (select count(*) from email_outbox where created_by in (:ids)"
                                + "      or updated_by in (:ids))")
                        .param(
                                "ids",
                                java.util.stream.Stream.concat(leaving.stream(), gone.stream())
                                        .toList())
                        .query(Long.class)
                        .single()))
                .as("seed %s: nothing names a closed account", seed)
                .isZero();
        assertThat(tx.<Long>execute(status -> jdbc.sql("select count(*) from bookings where source = 'PROMOTION'")
                        .query(Long.class)
                        .single()))
                .as("seed %s: the run promoted somebody", seed)
                .isPositive();
        assertThat(tx.<Long>execute(status -> jdbc.sql("select (select count(*) from bookings where source = 'STAFF')"
                                + " + (select count(*) from waitlist_entries where source = 'STAFF')")
                        .query(Long.class)
                        .single()))
                .as("seed %s: staff got a seat or a place for somebody", seed)
                .isPositive();
    }

    private Optional<UUID> held(UUID classId, UUID customer) {
        return tx.execute(
                status -> jdbc.sql("select id from bookings where class_id = :class and customer_id = :customer"
                                + " and status = 'CONFIRMED'")
                        .param("class", classId)
                        .param("customer", customer)
                        .query(UUID.class)
                        .optional());
    }

    private Optional<UUID> anyHeld(UUID classId, int roll) {
        List<UUID> held = tx.execute(status -> jdbc.sql(
                        "select id from bookings where class_id = :class and status = 'CONFIRMED' order by id")
                .param("class", classId)
                .query(UUID.class)
                .list());
        return held.isEmpty() ? Optional.empty() : Optional.of(held.get(roll % held.size()));
    }

    private Optional<UUID> place(UUID classId, UUID customer) {
        return tx.execute(
                status -> jdbc.sql("select id from waitlist_entries where class_id = :class and customer_id = :customer"
                                + " and status = 'WAITING'")
                        .param("class", classId)
                        .param("customer", customer)
                        .query(UUID.class)
                        .optional());
    }
}
