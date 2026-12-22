package com.example.studiobooking.classes;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.common.error.FieldErrorItem;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.time.StudioTime;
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
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Staff work on classes. Any staff member may create one (contract x-ownership: none). */
@Service
@PreAuthorize("hasRole('STAFF')")
public class ClassManagementService {

    private static final DateTimeFormatter LOCAL_INPUT =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm").withResolverStyle(ResolverStyle.STRICT);
    private static final String LOCAL_SHAPE = "[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}";
    // Keeps every derived instant (UTC, two years on) inside RFC 3339's four-digit years.
    private static final int LAST_YEAR = 9990;
    private static final int START_STEP_MINUTES = 5;

    private final ClassRepository classes;
    private final TeachingStaff staff;
    private final ClassViews views;
    private final StudioTime studioTime;
    private final Clock clock;

    ClassManagementService(
            ClassRepository classes, TeachingStaff staff, ClassViews views, StudioTime studioTime, Clock clock) {
        this.classes = classes;
        this.staff = staff;
        this.views = views;
        this.studioTime = studioTime;
        this.clock = clock;
    }

    public TeacherList teachers() {
        return new TeacherList(staff.active());
    }

    /**
     * Stores a Scheduled class (FR-54). Lock order (ADR-001 §2): the class does not exist yet, so only account rows
     * are locked, the caller's and the teacher's together; "now" is read after they are granted.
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
        if (!assignment.callerIsStaff()) {
            throw new AccessDeniedException("The caller is no longer staff");
        }
        var now = clock.instant();
        var start = checkStart(input.startLocal(), now);
        var errors = new ArrayList<FieldErrorItem>();
        start.error().ifPresent(errors::add);
        var teacherName = assignment.teacherName();
        if (teacherName == null) {
            errors.add(new FieldErrorItem("teacherId", "Choose an active staff member", "teacher-not-active"));
        }
        if (!errors.isEmpty()) {
            throw new RequestValidationException(errors);
        }
        var startAt = Objects.requireNonNull(start.instant());
        var price = input.priceUsd();
        var details = new StudioClass.Details(
                input.title(),
                input.description(),
                input.durationMinutes(),
                input.teacherId(),
                input.capacity(),
                price == null ? null : new BigDecimal(price));
        var saved = classes.saveAndFlush(
                StudioClass.scheduled(details, startAt, studioTime.identityRetainedUntil(startAt)));
        return views.staff(saved, Objects.requireNonNull(saved.getId()), Objects.requireNonNull(teacherName), now);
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
