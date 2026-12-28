package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.web.PageResponse;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.IntStream;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Who is waiting for a class, in order (FR-68), or was when it was cancelled (AC-32.4). One of the only places staff
 * see customers' personal data (FR-90). The same statements for 1 entry or 100.
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class ClassWaitlist {

    private final WaitlistEntryRepository entries;
    private final ClassCatalogue catalogue;
    private final CustomerActivity customers;

    ClassWaitlist(WaitlistEntryRepository entries, ClassCatalogue catalogue, CustomerActivity customers) {
        this.entries = entries;
        this.catalogue = catalogue;
        this.customers = customers;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ) // one snapshot: a class being cancelled
    public PageResponse<RosterWaitlistEntry> of(UUID classId, int page, int size) {
        // As for the roster: those who had left, or had been told they got no seat, have another status.
        var listed = catalogue.reference(classId).status() == ClassStatus.CANCELLED
                ? WaitlistStatus.CANCELLED_BY_STUDIO
                : WaitlistStatus.WAITING;
        var request = PageRequest.of(page, size);
        var found = entries.findByClassIdAndStatusOrderByQueueNo(classId, listed, request);
        var contacts = customers.contacts(found.stream()
                .map(WaitlistEntry::getCustomerId)
                .filter(Objects::nonNull)
                .toList());
        // Position is the rank by join order among those listed (ADR-001 §5).
        var rows = IntStream.range(0, found.getNumberOfElements())
                .mapToObj(i -> {
                    var entry = found.getContent().get(i);
                    return new RosterWaitlistEntry(
                            Objects.requireNonNull(entry.getId()),
                            (int) request.getOffset() + i + 1,
                            entry.getCustomerId() == null ? null : contacts.get(entry.getCustomerId()),
                            entry.getJoinedAt(),
                            entry.getSource());
                })
                .toList();
        return PageResponse.of(new PageImpl<>(rows, request, found.getTotalElements()), row -> row);
    }
}
