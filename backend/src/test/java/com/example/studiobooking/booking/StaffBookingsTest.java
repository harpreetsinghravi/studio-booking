package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.ProblemException;
import com.example.studiobooking.common.persistence.BaseEntity;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

/** The staff cancellation's rules, with the database mocked. The real one is in CancellationApiIT. */
@ExtendWith(MockitoExtension.class)
class StaffBookingsTest {

    private static final UUID CLASS = UUID.randomUUID();
    private static final UUID ANA = UUID.randomUUID();
    private static final UUID MIRA = UUID.randomUUID();
    private static final UUID BOOKING = UUID.randomUUID();
    private static final Instant START = Instant.parse("2027-01-16T15:00:00Z");

    @Mock
    BookingRepository bookings;

    @Mock
    ClassLocks locks;

    @Mock
    ClassCatalogue catalogue;

    @Mock
    CustomerActivity customers;

    @Mock
    TeachingStaff staff;

    @Mock
    Notifications notifications;

    @Mock
    TransactionRetry retry;

    @Mock
    SeatAllocator allocator;

    @Mock
    WaitlistEntryRepository entries;

    private final Booking booking = Booking.of(BookingSource.SELF, CLASS, ANA, START.minusSeconds(999_999), START);

    @BeforeEach
    void setUp() {
        var principal = new AppUserPrincipal(MIRA, Set.of("STAFF", "TEACHER"), 0, START);
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
        ReflectionTestUtils.setField(booking, BaseEntity.class, "id", BOOKING, UUID.class);
        lenient().when(retry.execute(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        lenient().when(bookings.classIdOf(BOOKING)).thenReturn(Optional.of(CLASS));
        lenient().when(bookings.findById(BOOKING)).thenReturn(Optional.of(booking));
        lenient().when(bookings.saveAndFlush(booking)).thenReturn(booking);
        lenient().when(staff.lockCaller(MIRA)).thenReturn(true);
        lenient()
                .when(locks.lockForSeatChange(CLASS))
                .thenReturn(new ClassSeatSnapshot(CLASS, 6, 1, 0, ClassStatus.SCHEDULED, START, null));
        lenient()
                .when(customers.contacts(Set.of(ANA)))
                .thenReturn(Map.of(ANA, new CustomerContact(ANA, "Ana Ruiz", "ana@example.com", "555-0142")));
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
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    @BeforeEach
    void theCustomerIsActive() {
        lenient().when(customers.lockActiveCustomer(ANA)).thenReturn(true);
    }

    private StaffBookings service(Instant now) {
        return new StaffBookings(
                bookings,
                locks,
                catalogue,
                customers,
                staff,
                notifications,
                retry,
                allocator,
                new SeatRequests(
                        bookings,
                        entries,
                        customers,
                        catalogue,
                        notifications,
                        allocator,
                        new SeatRules(new StudioTime(ZoneId.of("America/New_York"))),
                        new StudioTime(ZoneId.of("America/New_York"))),
                entries,
                Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    @DisplayName("AC-23.2 RULE-05 one second before the start: class, then caller, then booking, then one email")
    void should_cancelUntilTheStart() {
        var cancelled = service(START.minusSeconds(1)).cancel(BOOKING);

        var order = inOrder(locks, staff, bookings, notifications);
        order.verify(locks).lockForSeatChange(CLASS);
        order.verify(staff).lockCaller(MIRA);
        order.verify(bookings).findById(BOOKING);
        order.verify(bookings).saveAndFlush(booking);
        var email = ArgumentCaptor.forClass(EmailRequest.class);
        order.verify(notifications).enqueue(email.capture());
        assertThat(email.getValue().template()).isEqualTo(EmailTemplate.BOOKING_CANCELLED);
        assertThat(email.getValue().recipient()).isEqualTo("ana@example.com");
        assertThat(cancelled.status()).isEqualTo(BookingStatus.CANCELLED_BY_STAFF);
        assertThat(cancelled.customer().name()).isEqualTo("Ana Ruiz");
    }

    @Test
    @DisplayName("AC-23.2 at the start it is refused and nothing changes")
    void should_refuseAtTheStart() {
        assertThatThrownBy(() -> service(START).cancel(BOOKING))
                .isInstanceOfSatisfying(
                        BusinessRuleException.class,
                        refused -> assertThat(refused.type()).isEqualTo("class-started"));

        assertThat(booking.getStatus()).isEqualTo(BookingStatus.CONFIRMED);
        verifyNoInteractions(notifications);
    }

    @Test
    @DisplayName("NFR-05 a repeat answers unchanged and sends nothing; the customer's own cancellation is kept")
    void should_notCancelTwice() {
        booking.cancel(BookingStatus.CANCELLED_BY_STAFF, START.minusSeconds(60), MIRA);
        assertThat(service(START.plusSeconds(60)).cancel(BOOKING).cancelledAt()).isEqualTo(START.minusSeconds(60));

        ReflectionTestUtils.setField(booking, "status", BookingStatus.CANCELLED_BY_CUSTOMER);
        assertThatThrownBy(() -> service(START.minusSeconds(1)).cancel(BOOKING))
                .isInstanceOf(NotConfirmedException.class);

        verify(bookings, never()).saveAndFlush(any());
        verifyNoInteractions(notifications);
    }

    @Test
    @DisplayName("FR-81 a caller deactivated while waiting for the class cancels nothing")
    void should_refuseADeactivatedCaller() {
        when(staff.lockCaller(MIRA)).thenReturn(false);

        assertThatThrownBy(() -> service(START.minusSeconds(1)).cancel(BOOKING))
                .isInstanceOf(AccessDeniedException.class);

        verify(bookings, never()).saveAndFlush(any());
        verifyNoInteractions(notifications);
    }

    @Test
    @DisplayName(
            "FR-72 a booking for a customer: class, then the caller, then the customer, stored as staff's, no limit")
    void should_bookForACustomer() {
        when(customers.recordBooking(ANA, START.minusSeconds(3600 * 48)))
                .thenReturn(Optional.of(new CustomerContact(ANA, "Ana Ruiz", "ana@example.com", null)));
        when(bookings.saveAndFlush(any())).thenAnswer(call -> {
            Booking made = call.getArgument(0);
            ReflectionTestUtils.setField(made, BaseEntity.class, "id", BOOKING, UUID.class);
            return made;
        });
        when(locks.lockForSeatChange(CLASS))
                .thenReturn(new ClassSeatSnapshot(CLASS, 6, 0, 0, ClassStatus.SCHEDULED, START, null));

        var made = service(START.minusSeconds(3600 * 48)).book(CLASS, ANA);

        assertThat(made.source()).isEqualTo(BookingSource.STAFF);
        var order = inOrder(locks, staff, customers, bookings);
        order.verify(locks).lockForSeatChange(CLASS);
        order.verify(staff).lockCaller(MIRA);
        order.verify(customers).recordBooking(any(), any());
        order.verify(bookings).saveAndFlush(any());
        verify(bookings, never()).ownBookingsAfter(any(), any());
    }

    @Test
    @DisplayName("FR-72 a customer who is not Active: customer-not-active, nothing stored or queued")
    void should_refuseAnInactiveCustomer() {
        when(locks.lockForSeatChange(CLASS))
                .thenReturn(new ClassSeatSnapshot(CLASS, 6, 0, 0, ClassStatus.SCHEDULED, START, null));
        when(customers.lockActiveCustomer(ANA)).thenReturn(false);

        assertThatThrownBy(() -> service(START.minusSeconds(3600 * 48)).book(CLASS, ANA))
                .isInstanceOfSatisfying(
                        ProblemException.class,
                        refused -> assertThat(refused.type()).isEqualTo("customer-not-active"));

        verify(bookings, never()).saveAndFlush(any());
        verifyNoInteractions(notifications);
    }

    @Test
    @DisplayName("a caller who is no longer staff books and lists nothing")
    void should_refuseAFormerStaffMember() {
        when(staff.lockCaller(MIRA)).thenReturn(false);

        assertThatThrownBy(() -> service(START).book(CLASS, ANA)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service(START).addToWaitlist(CLASS, ANA)).isInstanceOf(AccessDeniedException.class);

        verifyNoInteractions(entries, notifications);
    }
}
