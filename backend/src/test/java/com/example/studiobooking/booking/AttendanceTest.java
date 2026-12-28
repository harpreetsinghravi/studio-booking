package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.classes.ClassCatalogue;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.ProblemException;
import com.example.studiobooking.common.persistence.BaseEntity;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.time.StudioTime;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

/** RULE-12 and the order of the locks, without a database. */
@ExtendWith(MockitoExtension.class)
class AttendanceTest {

    private static final UUID MIRA = UUID.randomUUID();
    private static final UUID CLASS = UUID.randomUUID();
    private static final UUID BOOKING = UUID.randomUUID();
    private static final Instant START = Instant.parse("2027-01-12T23:30:00Z");

    @Mock
    BookingRepository bookings;

    @Mock
    AttendanceMarkRepository marks;

    @Mock
    ClassCatalogue catalogue;

    @Mock
    TeachingStaff staff;

    private final Booking booking =
            Booking.of(BookingSource.SELF, CLASS, UUID.randomUUID(), START.minusSeconds(999_999), START);

    @BeforeEach
    void setUp() {
        var principal = new AppUserPrincipal(MIRA, Set.of("STAFF", "TEACHER"), 0, START);
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
        lenient().when(staff.lockCaller(MIRA)).thenReturn(true);
        lenient().when(bookings.lockById(BOOKING)).thenReturn(Optional.of(booking));
        lenient()
                .when(catalogue.reference(CLASS))
                .thenReturn(new ClassRef(
                        CLASS,
                        "Wheel",
                        START,
                        START.plusSeconds(7200),
                        "Mira Chen",
                        ClassStatus.SCHEDULED,
                        START.minusSeconds(7200)));
        lenient().when(marks.saveAndFlush(any())).thenAnswer(call -> {
            AttendanceMark mark = call.getArgument(0);
            ReflectionTestUtils.setField(mark, BaseEntity.class, "updatedAt", START, Instant.class);
            return mark;
        });
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private Attendance service(Instant now) {
        return new Attendance(
                bookings,
                marks,
                catalogue,
                staff,
                new StudioTime(ZoneId.of("America/New_York")),
                Clock.fixed(now, ZoneOffset.UTC));
    }

    @ParameterizedTest
    @CsvSource({
        "2027-01-12T23:29:59Z, attendance-window-not-open",
        "2027-01-12T23:30:00Z,",
        "2027-01-19T23:30:00Z,",
        "2027-01-19T23:30:01Z, attendance-window-closed"
    })
    @DisplayName("AC-33.3 to AC-33.5 both ends of the window are in it")
    void should_keepTheWindow(Instant now, String refusal) {
        if (refusal == null) {
            assertThat(service(now).mark(BOOKING, AttendanceValue.ATTENDED).firstMarkedAt())
                    .isEqualTo(now);
        } else {
            assertThatThrownBy(() -> service(now).mark(BOOKING, AttendanceValue.ATTENDED))
                    .isInstanceOfSatisfying(
                            ProblemException.class,
                            refused -> assertThat(refused.type()).isEqualTo(refusal));
            verify(marks, never()).saveAndFlush(any());
        }
    }

    @Test
    @DisplayName("the caller's account is locked before the booking row, and the mark is read after both")
    void should_lockInOrder() {
        service(START).mark(BOOKING, AttendanceValue.NO_SHOW);

        var order = inOrder(staff, bookings, marks);
        order.verify(staff).lockCaller(MIRA);
        order.verify(bookings).lockById(BOOKING);
        order.verify(marks).findByBookingId(BOOKING);
    }

    @Test
    @DisplayName("a cancelled booking and a caller who is no longer staff mark nothing")
    void should_refuse() {
        booking.cancel(BookingStatus.CANCELLED_BY_STAFF, START, MIRA);
        assertThatThrownBy(() -> service(START).mark(BOOKING, AttendanceValue.ATTENDED))
                .isInstanceOf(NotConfirmedException.class);

        when(staff.lockCaller(MIRA)).thenReturn(false);
        assertThatThrownBy(() -> service(START).mark(BOOKING, AttendanceValue.ATTENDED))
                .isInstanceOf(AccessDeniedException.class);

        verify(marks, never()).saveAndFlush(any());
    }
}
