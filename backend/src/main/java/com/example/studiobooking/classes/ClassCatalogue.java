package com.example.studiobooking.classes;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.web.PageResponse;
import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The public read side of classes (FR-01..06): anyone may call it, so it returns only what the contract lists. A
 * page costs three statements (rows, count, teacher names) whatever its size; one class costs two.
 */
@Service
@Transactional(readOnly = true)
public class ClassCatalogue {

    private final ClassRepository classes;
    private final TeachingStaff staff;
    private final ClassViews views;
    private final Clock clock;

    ClassCatalogue(ClassRepository classes, TeachingStaff staff, ClassViews views, Clock clock) {
        this.classes = classes;
        this.staff = staff;
        this.views = views;
        this.clock = clock;
    }

    public PageResponse<ClassSummary> schedule(int page, int size) {
        var now = clock.instant();
        var rows = classes.upcoming(now, PageRequest.of(page, size));
        Set<UUID> teachers =
                rows.getContent().stream().map(ScheduleRow::teacherId).collect(Collectors.toSet());
        var names = staff.names(teachers);
        return PageResponse.of(rows, row -> views.summary(row, names.getOrDefault(row.teacherId(), ""), now));
    }

    /** Also answers for a class that has started: My bookings links to it. */
    public ClassDetails details(UUID id) {
        var found = classes.findById(id).orElseThrow(ClassCatalogue::notFound);
        var names = staff.names(Set.of(found.getTeacherId()));
        return views.details(found, names.getOrDefault(found.getTeacherId(), ""), clock.instant());
    }

    /** The class as a booking shows it; 404 if there is none. For the {@code booking} module. */
    public ClassRef reference(UUID id) {
        var found = classes.findById(id).orElseThrow(ClassCatalogue::notFound);
        var names = staff.names(Set.of(found.getTeacherId()));
        return views.reference(found, names.getOrDefault(found.getTeacherId(), ""));
    }

    /** Many classes as bookings show them, in two statements. For the {@code booking} module. */
    public Map<UUID, ClassRef> references(Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        var found = classes.findAllById(ids);
        var names = staff.names(found.stream().map(StudioClass::getTeacherId).collect(Collectors.toSet()));
        return found.stream()
                .map(each -> views.reference(each, names.getOrDefault(each.getTeacherId(), "")))
                .collect(Collectors.toMap(ClassRef::id, Function.identity()));
    }

    /**
     * Which of these classes start after {@code at}, as plain values: nothing of a class is kept in the persistence
     * context, so it can be asked before the class lock. For the {@code booking} module.
     */
    public Set<UUID> startingAfter(Collection<UUID> ids, Instant at) {
        return ids.isEmpty() ? Set.of() : classes.idsStartingAfter(ids, at);
    }

    static NotFoundException notFound() {
        return new NotFoundException("This class doesn’t exist. It may have been removed.");
    }
}
