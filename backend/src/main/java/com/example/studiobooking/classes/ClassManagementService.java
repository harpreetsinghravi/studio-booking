package com.example.studiobooking.classes;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.FieldErrorItem;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.common.web.PageResponse;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Staff work on classes. Every staff member may see and change every class (contract x-ownership: any class).
 * Lock order (ADR-001 §2): the class first, then accounts; "now" is read after the locks are granted.
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class ClassManagementService {

    private static final DateTimeFormatter LOCAL_INPUT =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm").withResolverStyle(ResolverStyle.STRICT);
    private static final String LOCAL_SHAPE = "[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}";
    // Keeps every derived instant (UTC, two years on) inside RFC 3339's four-digit years.
    private static final int LAST_YEAR = 9990;
    private static final int START_STEP_MINUTES = 5;

    private static final String TIME_LOCKED =
            "People are booked on this class. Cancel it and create a new one to change the time.";

    private static final String HAS_HISTORY = "This class has had bookings, so it can’t be deleted. Cancel it instead.";

    private final ClassRepository classes;
    private final ClassLocks locks;
    private final ClassSeatHooks hooks;
    private final TransactionRetry retry;
    private final EntityManager entityManager;
    private final TeachingStaff staff;
    private final ClassViews views;
    private final StudioTime studioTime;
    private final Clock clock;

    ClassManagementService(
            ClassRepository classes,
            ClassLocks locks,
            ClassSeatHooks hooks,
            TransactionRetry retry,
            EntityManager entityManager,
            TeachingStaff staff,
            ClassViews views,
            StudioTime studioTime,
            Clock clock) {
        this.classes = classes;
        this.locks = locks;
        this.hooks = hooks;
        this.retry = retry;
        this.entityManager = entityManager;
        this.staff = staff;
        this.views = views;
        this.studioTime = studioTime;
        this.clock = clock;
    }

    public TeacherList teachers() {
        return new TeacherList(staff.active());
    }

    /** Upcoming classes, or those that started in the last 30 days (FR-57). Three statements whatever the size. */
    @Transactional(readOnly = true)
    public PageResponse<StaffClassListItem> list(ClassPeriod period, @Nullable UUID teacherId, int page, int size) {
        var now = clock.instant();
        var request = PageRequest.of(page, size);
        var rows = switch (period) {
            case UPCOMING -> classes.staffUpcoming(now, teacherId, request);
            case RECENT -> classes.staffRecent(studioTime.recentClassesFrom(now), now, teacherId, request);
        };
        var names = staff.names(
                rows.getContent().stream().map(StaffClassRow::teacherId).collect(Collectors.toSet()));
        return PageResponse.of(rows, row -> views.listItem(row, names.getOrDefault(row.teacherId(), ""), now));
    }

    /** One class as the back-office list shows it, for the roster of the {@code booking} module. 404 if none. */
    @Transactional(readOnly = true)
    public StaffClassListItem listItem(UUID id, Instant now) {
        var found = find(id);
        var names = staff.names(Set.of(found.getTeacherId()));
        return views.listItem(found, names.getOrDefault(found.getTeacherId(), ""), now);
    }

    /** One class for editing, also what a copy is filled from (FR-64). */
    @Transactional(readOnly = true)
    public StaffClass get(UUID id) {
        return view(find(id), clock.instant());
    }

    /**
     * Stores a Scheduled class (FR-54). The class does not exist yet, so only account rows are locked, the caller's and the
     * teacher's together.
     *
     * @param inputErrors what the field rules already found, answered together with the start's own error
     */
    @Transactional
    public StaffClass create(ClassInput input, List<FieldErrorItem> inputErrors) {
        if (!inputErrors.isEmpty()) {
            // Nothing will be stored, so no lock is needed: report the start too, so one answer names every field.
            var errors = new ArrayList<>(inputErrors);
            if (errors.stream().noneMatch(error -> "startLocal".equals(error.field()))) {
                checkStart(input.startLocal(), clock.instant()).error().ifPresent(errors::add);
            }
            throw new RequestValidationException(errors);
        }
        var actor = CurrentActor.id();
        var assignment = staff.lockForAssignment(input.teacherId(), actor);
        requireStaff(assignment.callerIsStaff());
        var now = clock.instant();
        var start = checkStart(input.startLocal(), now);
        var errors = new ArrayList<FieldErrorItem>();
        start.error().ifPresent(errors::add);
        var teacherName = assignment.teacherName();
        if (teacherName == null) {
            errors.add(teacherNotActive());
        }
        if (!errors.isEmpty()) {
            throw new RequestValidationException(errors);
        }
        var startAt = Objects.requireNonNull(start.instant());
        var saved = classes.saveAndFlush(
                StudioClass.scheduled(details(input), startAt, studioTime.identityRetainedUntil(startAt)));
        return views.staff(saved, Objects.requireNonNull(saved.getId()), Objects.requireNonNull(teacherName), now);
    }

    /**
     * Stores an edit (FR-58 to FR-62). The class is locked first, so of two edits from the same version the second
     * one sees the first and is refused (412), and nobody can book while the time or capacity rules are checked.
     */
    public StaffClass update(UUID id, long expectedVersion, ClassInput input, List<FieldErrorItem> inputErrors) {
        if (!inputErrors.isEmpty()) {
            // Nothing will be stored, so no lock is needed; a changed start is reported with the other fields.
            var current = find(id);
            var errors = new ArrayList<>(inputErrors);
            if (errors.stream().noneMatch(error -> "startLocal".equals(error.field())) && !keepsStart(current, input)) {
                checkStart(input.startLocal(), clock.instant()).error().ifPresent(errors::add);
            }
            throw new RequestValidationException(errors);
        }
        var actor = CurrentActor.id();
        return retry.execute(() -> updateLocked(id, expectedVersion, input, actor));
    }

    private StaffClass updateLocked(UUID id, long expectedVersion, ClassInput input, UUID actor) {
        var seats = locks.lockForSeatChange(id);
        var assignment = staff.lockForAssignment(input.teacherId(), actor);
        requireStaff(assignment.callerIsStaff());
        var now = clock.instant();
        // Loaded after the lock, so it is what the last committed edit left.
        var found = find(id);
        if (!Objects.equals(found.getVersion(), expectedVersion)) {
            throw new PreconditionFailedException();
        }
        requireEditable(seats, now);

        var keepsStart = keepsStart(found, input);
        var start = keepsStart ? new CheckedStart(found.getStartAt(), null) : checkStart(input.startLocal(), now);
        var timeChanges = input.durationMinutes() != found.getDurationMinutes()
                // A start that can't be read is a field error, not a change of time.
                || !keepsStart && parse(input.startLocal()) != null;
        if (timeChanges && (seats.confirmedCount() > 0 || seats.waitingCount() > 0)) {
            throw new BusinessRuleException("time-locked", TIME_LOCKED);
        }
        var errors = new ArrayList<FieldErrorItem>();
        start.error().ifPresent(errors::add);
        var teacherName = assignment.teacherName();
        if (teacherName == null) {
            errors.add(teacherNotActive());
        }
        if (!errors.isEmpty()) {
            throw new RequestValidationException(errors);
        }
        if (input.capacity() < seats.confirmedCount()) {
            throw new CapacityBelowBookedException(seats.confirmedCount());
        }

        var startAt = Objects.requireNonNull(start.instant());
        found.edit(details(input), startAt, studioTime.identityRetainedUntil(startAt));
        var saved = classes.saveAndFlush(found);
        if (input.capacity() > seats.capacity()) {
            // Fills the new seats from the waitlist in this transaction (FR-61); the counters then change in SQL.
            hooks.afterCapacityIncreased(
                    new ClassSeatSnapshot(
                            id,
                            input.capacity(),
                            seats.confirmedCount(),
                            seats.waitingCount(),
                            seats.status(),
                            startAt,
                            seats.waitlistClosedAt()),
                    now,
                    actor);
            entityManager.refresh(saved);
        }
        return views.staff(saved, id, Objects.requireNonNull(teacherName), now);
    }

    /** Removes a class that never had a booking or waitlist entry (FR-65, FR-66), started or not. */
    public void delete(UUID id) {
        var actor = CurrentActor.id();
        retry.execute(() -> {
            locks.lockForSeatChange(id);
            requireStaff(staff.lockCaller(actor));
            var found = find(id);
            if (found.isHasHistory()) {
                throw new BusinessRuleException("class-has-history", HAS_HISTORY);
            }
            classes.delete(found);
            return id;
        });
    }

    /**
     * Cancels a class that has not started (FR-63): its bookings and waitlist entries end first, each customer is
     * emailed, then the class. A repeat changes nothing and sends nothing, whether or not the class has started since.
     */
    public CancelClassResponse cancel(UUID id) {
        var actor = CurrentActor.id();
        return retry.execute(() -> cancelLocked(id, actor));
    }

    private CancelClassResponse cancelLocked(UUID id, UUID actor) {
        var seats = locks.lockForSeatChange(id);
        requireStaff(staff.lockCaller(actor));
        var now = clock.instant();
        if (seats.status() == ClassStatus.CANCELLED) {
            return new CancelClassResponse(id, ClassStatus.CANCELLED, 0, 0);
        }
        if (!seats.startAt().isAfter(now)) {
            throw new BusinessRuleException("class-started", "This class has started and can’t be cancelled.");
        }
        hooks.beforeClassCancelled(seats, now, actor);
        var found = find(id);
        found.cancel(now, actor);
        classes.saveAndFlush(found);
        SecurityLog.changedClass("class-cancelled", actor, id);
        // Under the lock the counters are exact, and all of what they count has just ended.
        return new CancelClassResponse(id, ClassStatus.CANCELLED, seats.confirmedCount(), seats.waitingCount());
    }

    private StudioClass find(UUID id) {
        return classes.findById(id).orElseThrow(ClassCatalogue::notFound);
    }

    private StaffClass view(StudioClass found, Instant now) {
        var names = staff.names(Set.of(found.getTeacherId()));
        return views.staff(
                found, Objects.requireNonNull(found.getId()), names.getOrDefault(found.getTeacherId(), ""), now);
    }

    /** The form sends the start back as studio time; unchanged, the stored instant stays. */
    private boolean keepsStart(StudioClass found, ClassInput input) {
        return studioTime.local(found.getStartAt()).equals(input.startLocal());
    }

    private static void requireStaff(boolean callerIsStaff) {
        if (!callerIsStaff) {
            throw new AccessDeniedException("The caller is no longer staff");
        }
    }

    private static void requireEditable(ClassSeatSnapshot seats, Instant now) {
        if (!seats.startAt().isAfter(now)) {
            throw new BusinessRuleException("class-started", "This class has started and can’t be edited.");
        }
        if (seats.status() == ClassStatus.CANCELLED) {
            throw new BusinessRuleException("class-cancelled", "This class has been cancelled and can’t be edited.");
        }
    }

    private static StudioClass.Details details(ClassInput input) {
        var price = input.priceUsd();
        return new StudioClass.Details(
                input.title(),
                input.description(),
                input.durationMinutes(),
                input.teacherId(),
                input.capacity(),
                price == null ? null : new BigDecimal(price));
    }

    private static FieldErrorItem teacherNotActive() {
        return new FieldErrorItem("teacherId", "Choose an active staff member", "teacher-not-active");
    }

    /** A start is either usable or has the one field error that says why not. */
    private record CheckedStart(
            @Nullable Instant instant, @Nullable FieldErrorItem problem) {

        Optional<FieldErrorItem> error() {
            return Optional.ofNullable(problem);
        }
    }

    private CheckedStart checkStart(String startLocal, Instant now) {
        var local = parse(startLocal);
        if (local == null) {
            return refused("pattern", ClassInput.START_REQUIRED);
        }
        return switch (studioTime.resolveClassStart(local)) {
            case StudioTime.ClassStart.Skipped skipped -> refused("nonexistent-local-time", skipped.message());
            case StudioTime.ClassStart.Repeated repeated -> refused("ambiguous-local-time", repeated.message());
            case StudioTime.ClassStart.Valid(var instant) -> {
                if (local.getMinute() % START_STEP_MINUTES != 0) {
                    yield refused("step", "Choose a time in 5-minute steps");
                }
                if (!instant.isAfter(now)) {
                    yield refused("start-in-past", "Choose a start time in the future");
                }
                yield new CheckedStart(instant, null);
            }
        };
    }

    /** Null for anything that is not a real date and time, such as 30 February. */
    private static @Nullable LocalDateTime parse(String value) {
        if (!value.matches(LOCAL_SHAPE)) {
            return null;
        }
        try {
            var parsed = LocalDateTime.parse(value, LOCAL_INPUT);
            return parsed.getYear() > LAST_YEAR ? null : parsed;
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static CheckedStart refused(String code, String message) {
        return new CheckedStart(null, new FieldErrorItem("startLocal", message, code));
    }
}
