package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.persistence.BaseEntity;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Limit;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class SeatAllocatorTest {

    private static final UUID CLASS = UUID.randomUUID();
    private static final UUID ANA = UUID.randomUUID();
    private static final Instant START = Instant.parse("2027-01-16T15:00:00Z");
    private static final Instant BEFORE = Instant.parse("2027-01-16T12:59:59Z");

    @Mock
    WaitlistEntryRepository entries;

    @Mock
    BookingRepository bookings;

    @Mock
    CustomerActivity activity;

    @Mock
    ClassCatalogue catalogue;

    @Mock
    Notifications notifications;

    private final StudioTime studioTime = new StudioTime(ZoneId.of("America/New_York"));

    private SeatAllocator allocator() {
        return new SeatAllocator(
                entries, bookings, activity, catalogue, notifications, new SeatRules(studioTime), studioTime);
    }

    private static ClassSeatSnapshot seats(int confirmed, int waiting, ClassStatus status, Instant closedAt) {
        return new ClassSeatSnapshot(CLASS, 2, confirmed, waiting, status, START, closedAt);
    }

    private static WaitlistEntry entry() {
        var entry = WaitlistEntry.of(WaitlistSource.SELF, CLASS, ANA, BEFORE.minusSeconds(60));
        ReflectionTestUtils.setField(entry, BaseEntity.class, "id", UUID.randomUUID(), UUID.class);
        return entry;
    }

    @Test
    @DisplayName("FR-44 the account, then the entry, then the booking, then one email to the promoted")
    void should_promoteInTheFixedOrder() {
        var entry = entry();
        when(entries.findByClassIdAndStatusOrderByQueueNo(CLASS, WaitlistStatus.WAITING, Limit.of(1)))
                .thenReturn(List.of(entry));
        when(activity.recordBooking(ANA, BEFORE))
                .thenReturn(Optional.of(new CustomerContact(ANA, "Ana Ruiz", "ana@example.com", null)));
        when(bookings.saveAndFlush(any())).thenAnswer(call -> {
            Booking booking = call.getArgument(0);
            ReflectionTestUtils.setField(booking, BaseEntity.class, "id", UUID.randomUUID(), UUID.class);
            return booking;
        });
        lenient()
                .when(catalogue.reference(CLASS))
                .thenReturn(new ClassRef(
                        CLASS,
                        "Pinch pots",
                        START,
                        START.plusSeconds(7200),
                        "Mira Chen",
                        ClassStatus.SCHEDULED,
                        Instant.parse("2027-01-16T13:00:00Z")));
        var ledger = new SeatLedger(seats(2, 3, ClassStatus.SCHEDULED, null));
        ledger.release();

        allocator().fillFromWaitlist(seats(2, 3, ClassStatus.SCHEDULED, null), ledger, BEFORE);

        var order = inOrder(activity, entries, bookings, notifications);
        order.verify(activity).recordBooking(ANA, BEFORE);
        order.verify(entries).saveAndFlush(entry);
        order.verify(bookings).saveAndFlush(any());
        var email = ArgumentCaptor.forClass(EmailRequest.class);
        order.verify(notifications).enqueue(email.capture());
        assertThat(email.getValue().template()).isEqualTo(EmailTemplate.SEAT_PROMOTED);
        assertThat(email.getValue().recipient()).isEqualTo("ana@example.com");
        assertThat(entry.getStatus()).isEqualTo(WaitlistStatus.PROMOTED);
        assertThat(ledger.free()).isZero();
    }

    @Test
    @DisplayName("an entry with no customer left is ended and passed over")
    void should_endAnAnonymousEntry() {
        var entry = entry();
        ReflectionTestUtils.setField(entry, "customerId", null);
        when(entries.findByClassIdAndStatusOrderByQueueNo(CLASS, WaitlistStatus.WAITING, Limit.of(1)))
                .thenReturn(List.of(entry))
                .thenReturn(List.of());

        allocator()
                .fillFromWaitlist(
                        seats(1, 1, ClassStatus.SCHEDULED, null),
                        new SeatLedger(seats(1, 1, ClassStatus.SCHEDULED, null)),
                        BEFORE);

        assertThat(entry.getStatus()).isEqualTo(WaitlistStatus.LEFT);
        verify(entries).saveAndFlush(entry);
        verifyNoInteractions(activity, bookings, notifications);
    }

    @ParameterizedTest
    @CsvSource({
        "SCHEDULED, 2027-01-16T13:00:00Z, , 1",
        "SCHEDULED, 2027-01-16T12:00:00Z, 2027-01-16T11:00:00Z, 1",
        "CANCELLED, 2027-01-16T12:00:00Z, , 1",
        "SCHEDULED, 2027-01-16T12:00:00Z, , 0"
    })
    @DisplayName("RULE-08 nothing happens at the cut-off, once closed, on a cancelled class or with nobody waiting")
    void should_promoteNobody(ClassStatus status, Instant now, Instant closedAt, int waiting) {
        var seats = seats(1, waiting, status, closedAt);

        allocator().fillFromWaitlist(seats, new SeatLedger(seats), now);

        verifyNoInteractions(entries, activity, bookings, notifications);
    }
}
