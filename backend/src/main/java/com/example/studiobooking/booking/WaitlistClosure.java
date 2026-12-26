package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassWaitlists;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.jobs.JobRunRecorder;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Limit;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * The {@code waitlist-closure} job (FR-45, FR-50, ADR-002): at each class's cut-off the entries still Waiting become
 * Not promoted. One transaction per class, under its lock, with everything read again inside it, so two runs at once,
 * a command on the same class or a restart can't end an entry or send its email twice.
 */
@Component
class WaitlistClosure {

    private static final String JOB = "waitlist-closure";

    private static final Logger log = LoggerFactory.getLogger(WaitlistClosure.class);

    private final ClassWaitlists waitlists;
    private final ClassLocks locks;
    private final ClassCatalogue catalogue;
    private final WaitlistEntryRepository entries;
    private final CustomerActivity activity;
    private final Notifications notifications;
    private final StudioTime studioTime;
    private final TransactionRetry retry;
    private final JobRunRecorder jobRuns;
    private final Clock clock;
    private final AtomicBoolean running = new AtomicBoolean();

    WaitlistClosure(
            ClassWaitlists waitlists,
            ClassLocks locks,
            ClassCatalogue catalogue,
            WaitlistEntryRepository entries,
            CustomerActivity activity,
            Notifications notifications,
            StudioTime studioTime,
            TransactionRetry retry,
            JobRunRecorder jobRuns,
            Clock clock) {
        this.waitlists = waitlists;
        this.locks = locks;
        this.catalogue = catalogue;
        this.entries = entries;
        this.activity = activity;
        this.notifications = notifications;
        this.studioTime = studioTime;
        this.retry = retry;
        this.jobRuns = jobRuns;
        this.clock = clock;
    }

    /** Every minute from start-up, so what fell due while the app was down is closed on the first run (NFR-09). */
    @Scheduled(fixedRateString = "PT60S")
    void scheduledRun() {
        if (!running.compareAndSet(false, true)) {
            return;
        }
        try {
            closeDue();
        } catch (RuntimeException e) {
            // The database was unreachable or similar. The next run picks everything up again.
            log.error("waitlist-closure run failed error={}", e.getClass().getSimpleName());
            tryRecordFailure(e);
        } finally {
            running.set(false);
        }
    }

    /**
     * One pass over the due classes. A class that fails is left for the next run and doesn't stop the others.
     * Returns how many entries ended. Package-private for tests (fixed clock).
     */
    int closeDue() {
        jobRuns.started(JOB);
        var ended = 0;
        String failure = null;
        for (var classId : waitlists.dueToClose(clock.instant())) {
            try {
                ended += retry.execute(() -> closeLocked(classId));
            } catch (NotFoundException e) {
                log.info("waitlist-closure class was deleted classId={}", classId);
            } catch (RuntimeException e) {
                // The type only: an exception message can quote row values (NFR-16).
                failure = e.getClass().getSimpleName();
                log.error("waitlist-closure class failed classId={} error={}", classId, failure);
            }
        }
        if (failure == null) {
            jobRuns.succeeded(JOB);
        } else {
            jobRuns.failed(JOB, failure);
        }
        return ended;
    }

    private int closeLocked(UUID classId) {
        var seats = locks.lockForSeatChange(classId);
        var now = clock.instant();
        // Again under the lock: another run may have closed it, or an edit may have moved the start.
        if (seats.waitlistClosedAt() != null || now.isBefore(studioTime.promotionCutoff(seats.startAt()))) {
            return 0;
        }
        var waiting = entries.findByClassIdAndStatusOrderByQueueNo(classId, WaitlistStatus.WAITING, Limit.unlimited());
        if (!waiting.isEmpty()) {
            waiting.forEach(entry -> entry.end(WaitlistStatus.NOT_PROMOTED, now, CurrentActor.SYSTEM));
            entries.saveAllAndFlush(waiting);
            // Once the class has started, "no seat came free" is no news to anybody (OI-L3).
            if (now.isBefore(seats.startAt())) {
                tell(classId, waiting);
            }
            log.info("waitlist closed classId={} entries={}", classId, waiting.size());
        }
        waitlists.recordClosed(classId, now);
        return waiting.size();
    }

    private void tell(UUID classId, List<WaitlistEntry> ended) {
        var contacts = activity.contacts(ended.stream()
                .map(WaitlistEntry::getCustomerId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet()));
        var classInfo = catalogue.reference(classId);
        contacts.values().forEach(contact -> notifications.enqueue(BookingViews.noSeat(contact, classInfo)));
    }

    private void tryRecordFailure(RuntimeException cause) {
        try {
            jobRuns.failed(JOB, cause.getClass().getSimpleName());
        } catch (RuntimeException e) {
            log.error(
                    "waitlist-closure could not record its failure error={}",
                    e.getClass().getSimpleName());
        }
    }
}
