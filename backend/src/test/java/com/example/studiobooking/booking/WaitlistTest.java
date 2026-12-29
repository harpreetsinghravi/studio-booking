package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.CustomerActivity;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassLocks;
import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.ProblemException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.assertj.core.api.Assertions;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

/** The order of the refusals of a join, and that nothing is written after one. */
@ExtendWith(MockitoExtension.class)
class WaitlistTest {

    private static final UUID CLASS = UUID.randomUUID();
    private static final UUID ANA = UUID.randomUUID();
    private static final Instant START = Instant.parse("2027-01-16T15:00:00Z");

    @Mock
    WaitlistEntryRepository entries;

    @Mock
    BookingRepository bookings;

    @Mock
    ClassLocks locks;

    @Mock
    ClassCatalogue catalogue;

    @Mock
    CustomerActivity activity;

    @Mock
    TransactionRetry retry;

    @BeforeEach
    void signIn() {
        var principal = new AppUserPrincipal(ANA, Set.of("CUSTOMER"), 0, START);
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
        lenient().when(retry.execute(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private Waitlist service(Instant now) {
        return new Waitlist(
                entries,
                bookings,
                locks,
                catalogue,
                new SeatRequests(
                        bookings,
                        entries,
                        activity,
                        catalogue,
                        null,
                        null,
                        new SeatRules(new StudioTime(ZoneId.of("America/New_York"))),
                        new StudioTime(ZoneId.of("America/New_York"))),
                activity,
                retry,
                new StudioInfo("Studio", List.of(), "(212) 555-0147", "hello@example.com", "America/New_York"),
                Clock.fixed(now, ZoneOffset.UTC));
    }

    @org.junit.jupiter.api.BeforeEach
    void theAccountIsActive() {
        org.mockito.Mockito.lenient().when(activity.lockActiveCustomer(ANA)).thenReturn(true);
    }

    private void seats(int confirmed, ClassStatus status) {
        when(locks.lockForSeatChange(CLASS))
                .thenReturn(new ClassSeatSnapshot(CLASS, 1, confirmed, 0, status, START, null));
    }

    @ParameterizedTest
    @CsvSource({
        "1, CANCELLED, 2027-01-04T15:00:00Z, class-cancelled",
        "1, SCHEDULED, 2027-01-16T15:00:00Z, class-started",
        "1, SCHEDULED, 2027-01-16T13:00:00Z, waitlist-closed",
        "0, SCHEDULED, 2027-01-16T13:00:00Z, waitlist-closed",
        "0, SCHEDULED, 2027-01-16T12:59:59Z, seats-available"
    })
    @DisplayName("FR-41 FR-42 a refused join writes nothing")
    void should_refuse(int confirmed, ClassStatus status, Instant now, String type) {
        seats(confirmed, status);

        assertThatThrownBy(() -> service(now).join(CLASS))
                .isInstanceOfSatisfying(
                        ProblemException.class,
                        refused -> Assertions.assertThat(refused.type()).isEqualTo(type));

        verify(entries, never()).saveAndFlush(any());
    }

    @Test
    @DisplayName("FR-30 an account that is no longer an Active customer joins nothing")
    void should_refuseAClosedAccount() {
        seats(1, ClassStatus.SCHEDULED);
        when(activity.lockActiveCustomer(ANA)).thenReturn(false);

        assertThatThrownBy(() -> service(Instant.parse("2027-01-04T15:00:00Z")).join(CLASS))
                .isInstanceOf(SessionEndedException.class);

        verify(entries, never()).saveAndFlush(any());
    }
}
