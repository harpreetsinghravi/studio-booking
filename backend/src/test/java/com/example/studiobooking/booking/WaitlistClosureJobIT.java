package com.example.studiobooking.booking;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.LockWaits;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.persistence.EntityManagerFactory;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The {@code waitlist-closure} job (FR-45, FR-50, NFR-09) with a fixed clock. "Wheel throwing basics" starts
 * Tue 12 Jan 2027 18:30, so its cut-off is 16:30.
 */
@IntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class WaitlistClosureJobIT {

    private static final String CUTOFF = "2027-01-12T16:30";

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    EntityManagerFactory entityManagers;

    @Autowired
    WaitlistClosure job;

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID cara;
    private UUID dan;
    private UUID wheel;
    private String carasSeat;
    private String anasEntry;
    private String bensEntry;

    @BeforeEach
    void aFullClassWithTwoWaiting() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T09:00");
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        dan = accounts.customer("dan@example.com", "Dan Weiss", true);
        wheel = classes.scheduled(mira, "Wheel throwing basics", "2027-01-12T18:30", 1);
        carasSeat = app.book(cara, wheel).json().get("id").asString();
        anasEntry = app.join(ana, wheel).json().get("id").asString();
        bensEntry = app.join(ben, wheel).json().get("id").asString();
        tx.executeWithoutResult(status -> jdbc.sql("delete from email_outbox").update());
    }

    @ParameterizedTest
    @CsvSource({"-1, 0, WAITING", "0, 2, NOT_PROMOTED", "1, 2, NOT_PROMOTED"})
    @DisplayName("AC-29.1 the waitlist closes at its cut-off, not a second before")
    void should_closeAtTheCutoff(int secondsAfter, int ended, String status) {
        clock.set(studioTime(CUTOFF).toInstant().plusSeconds(secondsAfter));

        assertThat(job.closeDue()).isEqualTo(ended);

        assertThat(status(anasEntry)).isEqualTo(status);
        assertThat(status(bensEntry)).isEqualTo(status);
        assertThat(templatesTo("ana@example.com")).hasSize(ended / 2);
        assertThat(closedAt(wheel) != null).isEqualTo(ended > 0);
    }

    @Test
    @DisplayName("AC-29.1 AC-29.3 five minutes on, both are told once and see the past item; nobody else is emailed")
    void should_tellEachWaitingCustomer(CapturedOutput output) {
        app.now("2027-01-12T16:35");

        job.closeDue();
        job.closeDue();

        assertThat(templatesTo("ana@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(templatesTo("ben@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(templatesTo("cara@example.com")).isEmpty();
        assertThat(templatesTo("mira@example.com")).isEmpty();
        var past = app.items(ana, "scope=PAST").json().get("content").get(0);
        assertThat(past.get("waitlistEntry").get("status").asString()).isEqualTo("NOT_PROMOTED");
        assertThat(past.get("waitlistEntry").get("endedAt").asString()).isEqualTo("2027-01-12T21:35:00Z");
        assertThat(app.items(ana, "scope=UPCOMING").json().get("content")).isEmpty();
        assertThat(app.state(ana, wheel).json().get("waitlistEntry").isNull()).isTrue();
        assertThat(endedBy(anasEntry)).isEqualTo(new UUID(0, 0));
        assertThat(waitingCount(wheel)).isZero();
        assertThat(lastRun("last_succeeded_at")).isNotNull();
        assertThat(lastRun("last_error")).isNull();
        assertThat(output.getOut())
                .contains("waitlist closed classId=" + wheel + " entries=2")
                .doesNotContain("ana@example.com", "Ana Ruiz", "Ben Okafor");
    }

    @Test
    @DisplayName("AC-28.9 a cancellation stored at the cut-off promotes nobody, and by 16:35 the entry is Not promoted")
    void should_neverPromoteAtTheCutoff() {
        app.now(CUTOFF);
        assertThat(app.cancelFor(mira, carasSeat).status()).isEqualTo(200);

        assertThat(status(anasEntry)).isEqualTo("WAITING");
        assertThat(app.details(wheel).json().get("seatsLeft").asInt()).isEqualTo(1);
        app.now("2027-01-12T16:35");
        job.closeDue();

        assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(templatesTo("ana@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(promotions()).isZero();
    }

    @Test
    @DisplayName("AC-29.2 after the closure a freed seat is anyone's to book")
    void should_openTheFreedSeatToAnyone() {
        app.now("2027-01-12T16:35");
        job.closeDue();
        app.now("2027-01-12T17:00");
        app.cancelFor(mira, carasSeat);
        app.now("2027-01-12T17:05");

        assertThat(app.book(dan, wheel).status()).isEqualTo(201);
        assertThat(promotions()).isZero();
    }

    @Test
    @DisplayName("AC-29.4 booking before the job ran closes her own entry: confirmation, no 'no seat' email")
    void should_notTellWhoBookedTheSeat() {
        app.now("2027-01-12T16:31");
        app.cancelFor(mira, carasSeat);
        assertThat(app.book(ana, wheel).status()).isEqualTo(201);

        job.closeDue();

        assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED");
        assertThat(templatesTo("ben@example.com")).containsExactly("WAITLIST_CLOSED");
    }

    @ParameterizedTest
    @CsvSource({"-1, 1", "0, 0", "1, 0"})
    @DisplayName("OI-L3 first reached after the class started, an entry ends without a 'no seat' email")
    void should_notEmailAboutAStartedClass(int secondsAfterStart, int emails) {
        clock.set(studioTime("2027-01-12T18:30").toInstant().plusSeconds(secondsAfterStart));

        assertThat(job.closeDue()).isEqualTo(2);

        assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(templatesTo("ana@example.com")).hasSize(emails);
        assertThat(templatesTo("ben@example.com")).hasSize(emails);
    }

    @Test
    @DisplayName("NFR-09 after downtime one run closes every overdue class, empty ones too, and leaves later ones")
    void should_catchUp() {
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-13T10:00", 1);
        var later = classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 1);
        var lateEntry = tx.execute(status -> classes.entry(later, dan));
        app.now("2027-01-14T09:00");

        job.closeDue();

        assertThat(closedAt(wheel)).isNotNull();
        assertThat(closedAt(pots)).isNotNull();
        assertThat(closedAt(later)).isNull();
        assertThat(status(lateEntry.toString())).isEqualTo("WAITING");
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("FR-45 a class that fails is left for the next run and doesn't stop the others")
    void should_goOnPastAClassThatFails(CapturedOutput output) {
        var earlier = classes.scheduled(mira, "Pinch pots", "2027-01-12T17:00", 1);
        tx.executeWithoutResult(status -> classes.entry(earlier, dan));
        tx.executeWithoutResult(status -> {
            jdbc.sql("""
                    create function test_refuse_closure() returns trigger language plpgsql as
                    $$ begin raise exception 'ana@example.com'; end $$""").update();
            jdbc.sql("create trigger test_refuse_closure before update on waitlist_entries for each row"
                            + " when (old.class_id = '" + earlier + "') execute function test_refuse_closure()")
                    .update();
        });
        app.now("2027-01-12T16:35");
        try {
            assertThat(job.closeDue()).isEqualTo(2);

            assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
            assertThat(closedAt(earlier)).isNull();
            assertThat(waitingCount(earlier)).isEqualTo(1);
            assertThat(templatesTo("dan@example.com")).isEmpty();
            assertThat((String) lastRun("last_error")).isNotBlank().doesNotContain("@");
            assertThat(output.getOut())
                    .contains("waitlist-closure class failed classId=" + earlier)
                    .doesNotContain("ana@example.com");
        } finally {
            tx.executeWithoutResult(status -> {
                jdbc.sql("drop trigger test_refuse_closure on waitlist_entries").update();
                jdbc.sql("drop function test_refuse_closure()").update();
            });
        }

        assertThat(job.closeDue()).isEqualTo(1);
        assertThat(templatesTo("dan@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("NFR-09 two runs at once end each entry once and send each email once")
    void should_runTwiceAtOnce() throws Exception {
        app.now("2027-01-12T16:35");
        Supplier<Integer> run = job::closeDue;

        var ended = new LockWaits(jdbc, tx).behind(() -> app.lockClass(wheel), List.of(run, run));

        assertThat(ended).containsExactlyInAnyOrder(2, 0);
        assertThat(templatesTo("ana@example.com")).containsExactly("WAITLIST_CLOSED");
        // The second run must have waited and found nothing, not failed on the first one's rows.
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("AC-28.8 a promotion that holds the class when the job arrives stands; the job ends only the rest")
    void should_waitForAPromotionInProgress() throws Exception {
        app.now("2027-01-12T16:29:59");
        var waits = new LockWaits(jdbc, tx);
        Supplier<Integer> cancel = () -> app.cancelFor(mira, carasSeat).status();
        Supplier<Integer> run = () -> {
            app.now("2027-01-12T16:35");
            return job.closeDue();
        };
        // Held on Ana's entry, the cancellation has the class lock and has read its time, 1 s before the cut-off.
        var results = waits.behind(
                () -> jdbc.sql("select id from waitlist_entries where id = cast(:id as uuid) for update")
                        .param("id", anasEntry)
                        .query(UUID.class)
                        .single(),
                List.of(cancel, run));

        assertThat(results).containsExactly(200, 1);
        assertThat(status(anasEntry)).isEqualTo("PROMOTED");
        assertThat(status(bensEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(templatesTo("ana@example.com")).containsExactly("SEAT_PROMOTED");
        assertThat(templatesTo("ben@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("AC-28.9 a cancellation at the cut-off behind the job finds the waitlist closed")
    void should_notPromoteBehindTheJob() throws Exception {
        app.now(CUTOFF);
        Supplier<Integer> run = job::closeDue;
        Supplier<Integer> cancel = () -> app.cancelFor(mira, carasSeat).status();

        var results = new LockWaits(jdbc, tx).behind(() -> app.lockClass(wheel), List.of(run, cancel));

        assertThat(results).containsExactly(2, 200);
        assertThat(promotions()).isZero();
        assertThat(templatesTo("ana@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("AC-29.4 booking in progress when the job arrives: the job sends her nothing")
    void should_waitForABookingInProgress() throws Exception {
        app.now("2027-01-12T16:31");
        app.cancelFor(mira, carasSeat);
        Supplier<Integer> book = () -> app.book(ana, wheel).status();
        Supplier<Integer> run = job::closeDue;

        var results = new LockWaits(jdbc, tx).behind(() -> app.lockClass(wheel), List.of(book, run));

        assertThat(results).containsExactly(201, 1);
        assertThat(templatesTo("ana@example.com")).containsExactly("BOOKING_CONFIRMED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("ADR-001 §6 a closed waitlist stays closed when the clock steps back")
    void should_stayClosed() {
        app.now("2027-01-12T16:30");
        job.closeDue();
        app.now("2027-01-12T16:29");

        assertThat(app.join(dan, wheel).type()).isEqualTo("waitlist-closed");
        app.cancelFor(mira, carasSeat);
        assertThat(promotions()).isZero();
    }

    @Test
    @DisplayName("FR-42 a class moved to a later time after its waitlist closed takes a waitlist again")
    void should_reopenForAMovedClass() {
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-12T17:00", 1);
        app.now("2027-01-12T16:00");
        job.closeDue();
        assertThat(closedAt(pots)).isNotNull();

        assertThat(app.edit(mira, pots, "Pinch pots", "2027-01-19T17:00", 120, 1)
                        .status())
                .isEqualTo(200);

        assertThat(closedAt(pots)).isNull();
        app.book(dan, pots);
        assertThat(app.join(ben, pots).status()).isEqualTo(201);
    }

    @Test
    @DisplayName(
            "FR-63 the job first, then the class is cancelled: entries stay Not promoted, the unsent email is dropped")
    void should_cancelAClassBehindTheJob() throws Exception {
        app.now("2027-01-12T16:35");

        var results = inOrder(job::closeDue, () -> app.cancelClass(mira, wheel).status());

        assertThat(results).containsExactly(2, 200);
        assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(mailStatusTo("ana@example.com")).containsExactly("WAITLIST_CLOSED SKIPPED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("FR-63 the class cancellation first: the job behind it ends nothing and sends nothing")
    void should_endNothingBehindACancellation() throws Exception {
        app.now("2027-01-12T16:35");

        var results = behindEntry(() -> app.cancelClass(mira, wheel).status(), job::closeDue);

        assertThat(results).containsExactly(200, 0);
        assertThat(status(anasEntry)).isEqualTo("CANCELLED_BY_STUDIO");
        assertThat(templatesTo("ana@example.com")).containsExactly("CLASS_CANCELLED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("AC-28.9 a capacity raise just before the cut-off holds the class: the job ends only the rest")
    void should_waitForACapacityRaise() throws Exception {
        app.now("2027-01-12T16:29:59");

        var results = behindEntry(() -> app.resize(mira, wheel, 2).status(), () -> {
            app.now("2027-01-12T16:35");
            return job.closeDue();
        });

        assertThat(results).containsExactly(200, 1);
        assertThat(status(anasEntry)).isEqualTo("PROMOTED");
        assertThat(status(bensEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(templatesTo("ana@example.com")).containsExactly("SEAT_PROMOTED");
        assertThat(templatesTo("ben@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("AC-28.9 a capacity raise behind the job promotes nobody")
    void should_notPromoteNewSeatsBehindTheJob() throws Exception {
        app.now("2027-01-12T16:35");

        var results = inOrder(job::closeDue, () -> app.resize(mira, wheel, 2).status());

        assertThat(results).containsExactly(2, 200);
        assertThat(promotions()).isZero();
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("FR-45 a join just before the cut-off holds the class: the job ends that entry too")
    void should_endAnEntryJoinedAsItArrived() throws Exception {
        app.now("2027-01-12T16:29:59");
        Supplier<Integer> join = () -> app.join(dan, wheel).status();
        Supplier<Integer> run = () -> {
            app.now("2027-01-12T16:35");
            return job.closeDue();
        };

        var results = new LockWaits(jdbc, tx).behindRowOf("dan@example.com", List.of(join, run));

        assertThat(results).containsExactly(201, 3);
        assertThat(waitingCount(wheel)).isZero();
        assertThat(templatesTo("dan@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("FR-42 a join behind the job is refused")
    void should_refuseAJoinBehindTheJob() throws Exception {
        app.now("2027-01-12T16:35");

        var results = inOrder(job::closeDue, () -> app.join(dan, wheel).status());

        assertThat(results).containsExactly(2, 422);
        assertThat(waitingCount(wheel)).isZero();
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("FR-43 leaving as the job arrives: the entry is Left and gets no 'no seat' email")
    void should_waitForALeaveInProgress() throws Exception {
        app.now("2027-01-12T16:35");

        var results = behindEntry(() -> app.leave(ana, anasEntry).status(), job::closeDue);

        assertThat(results).containsExactly(200, 1);
        assertThat(status(anasEntry)).isEqualTo("LEFT");
        assertThat(templatesTo("ana@example.com")).isEmpty();
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("FR-43 leaving behind the job: there is no place left to leave")
    void should_refuseALeaveBehindTheJob() throws Exception {
        app.now("2027-01-12T16:35");

        var results = inOrder(job::closeDue, () -> app.leave(ana, anasEntry).status());

        assertThat(results).containsExactly(2, 422);
        assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(templatesTo("ana@example.com")).containsExactly("WAITLIST_CLOSED");
        assertThat(lastRun("last_error")).isNull();
    }

    @Test
    @DisplayName("FR-59 a class with Not promoted entries moves; they stay ended and a new waitlist starts")
    void should_moveAClassWithEndedEntries() {
        app.now("2027-01-12T16:35");
        job.closeDue();
        app.cancelFor(mira, carasSeat);

        var moved = app.edit(mira, wheel, "Wheel throwing basics", "2027-01-19T18:30", 120, 1);

        assertThat(moved.status()).as(moved.body()).isEqualTo(200);
        assertThat(status(anasEntry)).isEqualTo("NOT_PROMOTED");
        assertThat(status(bensEntry)).isEqualTo("NOT_PROMOTED");
        app.book(dan, wheel);
        var again = app.join(ana, wheel);
        assertThat(again.status()).isEqualTo(201);
        assertThat(again.json().get("position").asInt()).isEqualTo(1);
        app.now("2027-01-19T16:30");
        assertThat(job.closeDue()).isEqualTo(1);
        assertThat(templatesTo("ana@example.com")).containsExactly("WAITLIST_CLOSED", "WAITLIST_CLOSED");
        assertThat(templatesTo("ben@example.com")).containsExactly("WAITLIST_CLOSED");
    }

    @Test
    @DisplayName("FR-45 a class moved between the job's first look and its lock is not closed")
    void should_judgeAMovedClassByItsNewStart() throws Exception {
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-12T17:00", 1);
        app.now("2027-01-12T16:00");
        Supplier<Integer> run = job::closeDue;

        new LockWaits(jdbc, tx)
                .behind(
                        () -> app.lockClass(pots),
                        List.of(run),
                        () -> jdbc.sql("update classes set start_at = start_at + interval '7 days' where id = :id")
                                .param("id", pots)
                                .update());

        assertThat(closedAt(pots)).isNull();
    }

    @Test
    @DisplayName("NFR-01 the job reads the same however many wait")
    void should_readTheSameForAnyNumber() {
        app.now("2027-01-12T16:35");
        var two = statements();
        app.now("2027-01-04T09:00");
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-12T18:00", 1);
        tx.executeWithoutResult(status -> classes.waiting(pots, 8));
        app.now("2027-01-12T16:35");

        assertThat(statements()).isEqualTo(two);
    }

    /** Both queue for the class lock in this order. */
    private List<Integer> inOrder(Supplier<Integer> first, Supplier<Integer> second) throws Exception {
        return new LockWaits(jdbc, tx).behind(() -> app.lockClass(wheel), List.of(first, second));
    }

    /** The first takes the class lock and then stops at Ana's entry; the second arrives meanwhile. */
    private List<Integer> behindEntry(Supplier<Integer> first, Supplier<Integer> second) throws Exception {
        return new LockWaits(jdbc, tx)
                .behind(
                        () -> jdbc.sql("select id from waitlist_entries where id = cast(:id as uuid) for update")
                                .param("id", anasEntry)
                                .query(UUID.class)
                                .single(),
                        List.of(first, second));
    }

    private List<String> mailStatusTo(String email) {
        return outbox.rowsTo(email).stream()
                .map(mail -> mail.get("template") + " " + mail.get("status"))
                .toList();
    }

    private long statements() {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        job.closeDue();
        return statistics.getPrepareStatementCount();
    }

    private String status(String entryId) {
        return tx.execute(status -> jdbc.sql("select status from waitlist_entries where id = cast(:id as uuid)")
                .param("id", entryId)
                .query(String.class)
                .single());
    }

    private UUID endedBy(String entryId) {
        return tx.execute(status -> jdbc.sql("select ended_by from waitlist_entries where id = cast(:id as uuid)")
                .param("id", entryId)
                .query(UUID.class)
                .single());
    }

    private Object closedAt(UUID classId) {
        return column(classId, "waitlist_closed_at");
    }

    private int waitingCount(UUID classId) {
        return ((Number) column(classId, "waiting_count")).intValue();
    }

    private Object column(UUID classId, String column) {
        return tx.execute(status -> jdbc.sql("select " + column + " from classes where id = :id")
                .param("id", classId)
                .query()
                .singleRow()
                .get(column));
    }

    private Object lastRun(String column) {
        return tx.execute(status -> jdbc.sql("select " + column + " from job_runs where job_name = 'waitlist-closure'")
                .query()
                .singleRow()
                .get(column));
    }

    private long promotions() {
        return tx.execute(status -> jdbc.sql("select count(*) from bookings where source = 'PROMOTION'")
                .query(Long.class)
                .single());
    }

    private List<String> templatesTo(String email) {
        return outbox.rowsTo(email).stream()
                .map(mail -> (String) mail.get("template"))
                .toList();
    }
}
