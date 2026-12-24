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
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.SessionEndedException;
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
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

/** The booking rules and their order, with the database mocked. The real one is in BookingApiIT. */
@ExtendWith(MockitoExtension.class)
class CustomerBookingsTest {

    private static final UUID CLASS = UUID.randomUUID();
    private static final UUID ANA = UUID.randomUUID();
    private static final Instant START = Instant.parse("2027-01-16T15:00:00Z");
    private static final Instant NOW = Instant.parse("2027-01-04T15:00:00Z");

    @Mock
    BookingRepository bookings;

    @Mock
    ClassLocks locks;

    @Mock
    ClassCatalogue catalogue;

    @Mock
    CustomerActivity activity;

    @Mock
    Notifications notifications;

    @Mock
    TransactionRetry retry;

    @BeforeEach
    void setUp() {
        var principal = new AppUserPrincipal(ANA, Set.of("CUSTOMER"), 0, NOW);
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
        lenient().when(retry.execute(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        lenient()
                .when(catalogue.reference(CLASS))
                .thenReturn(new ClassRef(
                        CLASS, "Pinch pots", START, START.plusSeconds(7200), "Mira Chen", ClassStatus.SCHEDULED));
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private CustomerBookings service(Instant now) {
        return new CustomerBookings(
                bookings,
                locks,
                catalogue,
                activity,
                notifications,
                retry,
                new StudioTime(ZoneId.of("America/New_York")),
                Clock.fixed(now, ZoneOffset.UTC));
    }

    private void seats(int capacity, int confirmed, ClassStatus status, Instant waitlistClosedAt) {
        when(locks.lockForSeatChange(CLASS))
                .thenReturn(new ClassSeatSnapshot(CLASS, capacity, confirmed, 0, status, START, waitlistClosedAt));
    }

    private void storing() {
        when(activity.recordBooking(any(), any()))
                .thenReturn(Optional.of(new CustomerContact("Ana Ruiz", "ana@example.com")));
        when(bookings.saveAndFlush(any())).thenAnswer(call -> {
            Booking booking = call.getArgument(0);
            ReflectionTestUtils.setField(booking, BaseEntity.class, "id", UUID.randomUUID(), UUID.class);
            return booking;
        });
    }

    @Test
    @DisplayName("AC-18.1 class lock, then the account, then the booking, then the email")
    void should_bookInTheFixedOrder() {
        seats(6, 0, ClassStatus.SCHEDULED, null);
        storing();

        var booked = service(NOW).book(CLASS);

        var order = inOrder(locks, activity, bookings, notifications);
        order.verify(locks).lockForSeatChange(CLASS);
        order.verify(activity).recordBooking(ANA, NOW);
        order.verify(bookings).saveAndFlush(any());
        var email = ArgumentCaptor.forClass(EmailRequest.class);
        order.verify(notifications).enqueue(email.capture());
        assertThat(email.getValue().template()).isEqualTo(EmailTemplate.BOOKING_CONFIRMED);
        assertThat(email.getValue().recipient()).isEqualTo("ana@example.com");
        assertThat(booked.status()).isEqualTo(BookingStatus.CONFIRMED);
        assertThat(booked.source()).isEqualTo(BookingSource.SELF);
        assertThat(booked.cancelBy()).isEqualTo(Instant.parse("2027-01-15T15:00:00Z"));
        assertThat(booked.cancellableOnline()).isTrue();
    }

    @Test
    @DisplayName("FR-30 an account that is no longer an Active customer books nothing")
    void should_refuseAClosedAccount() {
        seats(6, 0, ClassStatus.SCHEDULED, null);
        when(activity.recordBooking(ANA, NOW)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service(NOW).book(CLASS)).isInstanceOf(SessionEndedException.class);

        verify(bookings, never()).saveAndFlush(any());
        verifyNoInteractions(notifications);
    }

    @ParameterizedTest
    @CsvSource({
        "CANCELLED, 2027-01-04T15:00:00Z, class-cancelled",
        "SCHEDULED, 2027-01-16T15:00:00Z, class-started",
        "SCHEDULED, 2027-01-16T16:00:00Z, class-started"
    })
    @DisplayName("AC-18.5 AC-18.6 a cancelled or started class is refused before anything is written")
    void should_refuseAClosedClass(ClassStatus status, Instant now, String type) {
        seats(6, 0, status, null);

        assertThatThrownBy(() -> service(now).book(CLASS))
                .isInstanceOfSatisfying(
                        BusinessRuleException.class,
                        refused -> assertThat(refused.type()).isEqualTo(type));

        verifyNoInteractions(activity, notifications);
    }

    @Test
    @DisplayName("AC-18.2 a second booking names the first, even when the class is full")
    void should_nameTheExistingBooking() {
        seats(1, 1, ClassStatus.SCHEDULED, null);
        var existing = Booking.bySelf(CLASS, ANA, NOW, START);
        var id = UUID.randomUUID();
        ReflectionTestUtils.setField(existing, BaseEntity.class, "id", id, UUID.class);
        when(bookings.findByClassIdAndCustomerIdAndStatus(CLASS, ANA, BookingStatus.CONFIRMED))
                .thenReturn(Optional.of(existing));

        assertThatThrownBy(() -> service(NOW).book(CLASS))
                .isInstanceOfSatisfying(
                        AlreadyBookedException.class,
                        refused -> assertThat(refused.extensions()).containsEntry("existingId", id));

        verifyNoInteractions(activity, notifications);
    }

    @ParameterizedTest
    @CsvSource({
        "2027-01-16T12:59:59Z, , true",
        "2027-01-16T13:00:00Z, , false",
        "2027-01-04T15:00:00Z, 2027-01-04T14:00:00Z, false"
    })
    @DisplayName("AC-19.1 a full class refuses and says whether the waitlist is still open")
    void should_refuseAFullClass(Instant now, Instant closedAt, boolean open) {
        seats(6, 6, ClassStatus.SCHEDULED, closedAt);

        assertThatThrownBy(() -> service(now).book(CLASS))
                .isInstanceOfSatisfying(
                        ClassFullException.class,
                        refused -> assertThat(refused.extensions()).containsEntry("waitlistOpen", open));

        verifyNoInteractions(activity, notifications);
    }
}
