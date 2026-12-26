package com.example.studiobooking.classes;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.accounts.dto.TeacherAssignment;
import com.example.studiobooking.common.error.FieldErrorItem;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.ProblemException;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.persistence.TransactionRetry;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.time.StudioTime;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;

@ExtendWith(MockitoExtension.class)
class ClassManagementServiceTest {

    private static final UUID MIRA = UUID.randomUUID();
    private static final UUID POTS = UUID.randomUUID();
    private static final Instant NOW = Instant.parse("2027-01-04T15:00:00Z");

    @Mock
    ClassRepository classes;

    @Mock
    TeachingStaff staff;

    @Mock
    ClassLocks locks;

    @Mock
    ClassSeatHooks hooks;

    @Mock
    PlatformTransactionManager transactions;

    @Mock
    EntityManager entityManager;

    private ClassManagementService service() {
        var studio = new StudioTime(ZoneId.of("America/New_York"));
        return new ClassManagementService(
                classes,
                locks,
                hooks,
                new TransactionRetry(transactions),
                entityManager,
                staff,
                new ClassViews(studio),
                studio,
                Clock.fixed(NOW, ZoneOffset.UTC));
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    /** A class of 6 seats starting at {@code start}, locked with these counts and read at version 0. */
    private StudioClass stored(Instant start, int confirmed, int waiting, ClassStatus status) {
        var principal = new AppUserPrincipal(MIRA, Set.of("STAFF"), 0, NOW);
        SecurityContextHolder.getContext()
                .setAuthentication(UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of()));
        var found = StudioClass.scheduled(
                new StudioClass.Details("Pinch pots", "Make small bowls by hand.", 120, MIRA, 6, null), start, start);
        ReflectionTestUtils.setField(found, "id", POTS);
        ReflectionTestUtils.setField(found, "version", 0L);
        ReflectionTestUtils.setField(found, "createdAt", NOW);
        ReflectionTestUtils.setField(found, "updatedAt", NOW);
        when(locks.lockForSeatChange(POTS))
                .thenReturn(new ClassSeatSnapshot(POTS, 6, confirmed, waiting, status, start, null));
        lenient().when(classes.findById(POTS)).thenReturn(Optional.of(found));
        lenient().when(classes.saveAndFlush(found)).thenReturn(found);
        lenient().when(staff.lockForAssignment(MIRA, MIRA)).thenReturn(new TeacherAssignment(true, "Mira Chen"));
        lenient().when(staff.lockCaller(MIRA)).thenReturn(true);
        return found;
    }

    private static ClassInput edit(String startLocal, int durationMinutes, int capacity) {
        return new ClassInput(
                "Pinch pots", "Make small bowls by hand.", startLocal, durationMinutes, MIRA, capacity, null);
    }

    private static String typeOf(Throwable thrown) {
        return ((ProblemException) thrown).type();
    }

    @ParameterizedTest
    @CsvSource({"-1, class-started", "0, class-started", "1, ''"})
    @DisplayName("AC-12.4 a class can be edited until 1 s before its start, not at it or after")
    void should_stopEditingAtTheStart(int secondsToStart, String refusal) {
        var start = NOW.plusSeconds(secondsToStart);
        stored(start, 0, 0, ClassStatus.SCHEDULED);
        var input = edit(new StudioTime(ZoneId.of("America/New_York")).local(start), 120, 6);

        if (refusal.isEmpty()) {
            assertThat(service().update(POTS, 0, input, List.of()).id()).isEqualTo(POTS);
        } else {
            assertThatThrownBy(() -> service().update(POTS, 0, input, List.of()))
                    .satisfies(thrown -> assertThat(typeOf(thrown)).isEqualTo(refusal));
            verify(classes, never()).saveAndFlush(any());
        }
    }

    @ParameterizedTest
    @CsvSource({"1, 0, 2027-01-16T11:00, 120", "0, 1, 2027-01-16T10:00, 180", "3, 0, 2027-01-01T10:00, 120"})
    @DisplayName("AC-12.3 start and length are locked while anyone is booked or waiting")
    void should_lockTheTime(int confirmed, int waiting, String start, int duration) {
        stored(Instant.parse("2027-01-16T15:00:00Z"), confirmed, waiting, ClassStatus.SCHEDULED);

        assertThatThrownBy(() -> service().update(POTS, 0, edit(start, duration, 6), List.of()))
                .satisfies(thrown -> assertThat(typeOf(thrown)).isEqualTo("time-locked"));
        verify(classes, never()).saveAndFlush(any());
    }

    @Test
    @DisplayName("FR-62 capacity below the bookings is refused with the lowest allowed; equal is accepted")
    void should_keepCapacityAtLeastTheBookings() {
        stored(Instant.parse("2027-01-16T15:00:00Z"), 4, 0, ClassStatus.SCHEDULED);

        assertThatThrownBy(() -> service().update(POTS, 0, edit("2027-01-16T10:00", 120, 3), List.of()))
                .satisfies(thrown ->
                        assertThat(((ProblemException) thrown).extensions()).containsEntry("lowestAllowed", 4))
                .hasMessage("4 people are booked. Lowest allowed: 4");
        assertThat(service()
                        .update(POTS, 0, edit("2027-01-16T10:00", 120, 4), List.of())
                        .capacity())
                .isEqualTo(4);
        verifyNoInteractions(hooks);
    }

    @Test
    @DisplayName("FR-61 only a larger capacity calls the waitlist port, with the new capacity, after the save")
    void should_callThePortOnAnIncrease() {
        var found = stored(Instant.parse("2027-01-16T15:00:00Z"), 6, 2, ClassStatus.SCHEDULED);

        service().update(POTS, 0, edit("2027-01-16T10:00", 120, 8), List.of());

        var snapshot = ArgumentCaptor.forClass(ClassSeatSnapshot.class);
        var order = inOrder(classes, hooks, entityManager);
        order.verify(classes).saveAndFlush(found);
        order.verify(hooks).afterCapacityIncreased(snapshot.capture(), eq(NOW), eq(MIRA));
        order.verify(entityManager).refresh(found);
        assertThat(snapshot.getValue().capacity()).isEqualTo(8);
    }

    @Test
    @DisplayName("AC-12.2 another version is refused before any rule, and a cancelled class can't be edited")
    void should_refuseStaleAndCancelled() {
        stored(Instant.parse("2027-01-16T15:00:00Z"), 0, 0, ClassStatus.CANCELLED);
        var input = edit("2027-01-16T10:00", 120, 6);

        assertThatThrownBy(() -> service().update(POTS, 7, input, List.of()))
                .isInstanceOf(PreconditionFailedException.class);
        assertThatThrownBy(() -> service().update(POTS, 0, input, List.of()))
                .satisfies(thrown -> assertThat(typeOf(thrown)).isEqualTo("class-cancelled"));
        verify(classes, never()).saveAndFlush(any());
    }

    @Test
    @DisplayName("AC-14.1 a class with no history is deleted; one with history is refused")
    void should_deleteOnlyWithoutHistory() {
        var found = stored(Instant.parse("2027-01-16T15:00:00Z"), 0, 0, ClassStatus.SCHEDULED);

        service().delete(POTS);
        verify(classes).delete(found);

        ReflectionTestUtils.setField(found, "hasHistory", true);
        assertThatThrownBy(() -> service().delete(POTS))
                .satisfies(thrown -> assertThat(typeOf(thrown)).isEqualTo("class-has-history"));
        verify(classes).delete(found);
    }

    @Test
    @DisplayName("AC-14.3 a caller who is no longer Active staff deletes nothing")
    void should_recheckTheDeleter() {
        stored(Instant.parse("2027-01-16T15:00:00Z"), 0, 0, ClassStatus.SCHEDULED);
        when(staff.lockCaller(MIRA)).thenReturn(false);

        assertThatThrownBy(() -> service().delete(POTS)).isInstanceOf(AccessDeniedException.class);
        verify(classes, never()).delete(any());
    }

    private static ClassInput input(String startLocal) {
        return new ClassInput("Pinch pots", "Make small bowls by hand.", startLocal, 120, MIRA, 6, null);
    }

    private static List<FieldErrorItem> errorsOf(Throwable thrown) {
        return ((RequestValidationException) thrown).errors();
    }

    @Test
    @DisplayName("AC-08.2 with other bad fields nothing is locked or saved, and the past start is named too")
    void should_notLockForBadInput() {
        var title = new FieldErrorItem("title", "Title must be 3 to 80 characters", "min-length");

        assertThatThrownBy(() -> service().create(input("2027-01-01T10:00"), List.of(title)))
                .satisfies(thrown -> assertThat(errorsOf(thrown))
                        .extracting(FieldErrorItem::code)
                        .containsExactly("min-length", "start-in-past"));
        verifyNoInteractions(staff, classes);
    }

    @Test
    @DisplayName("AC-08.5 a past start and an inactive teacher are reported together, and nothing is saved")
    void should_reportStartAndTeacher() {
        when(staff.lockForAssignment(any(), any())).thenReturn(new TeacherAssignment(true, null));

        assertThatThrownBy(() -> service().create(input("2027-01-04T10:00"), List.of()))
                .satisfies(thrown -> assertThat(errorsOf(thrown))
                        .extracting(FieldErrorItem::code)
                        .containsExactly("start-in-past", "teacher-not-active"));
        verify(classes, never()).saveAndFlush(any());
    }

    @Test
    @DisplayName("AC-08.6 a caller who is no longer Active staff saves nothing")
    void should_recheckTheCaller() {
        when(staff.lockForAssignment(any(), any())).thenReturn(new TeacherAssignment(false, "Mira Chen"));

        assertThatThrownBy(() -> service().create(input("2027-01-16T10:00"), List.of()))
                .isInstanceOf(AccessDeniedException.class);
        verify(classes, never()).saveAndFlush(any());
    }

    @Test
    @DisplayName("FR-63 the port ends the bookings before the class is stored as Cancelled; the counts are answered")
    void should_cancelAfterTheBookings() {
        var found = stored(Instant.parse("2027-01-16T15:00:00Z"), 6, 2, ClassStatus.SCHEDULED);

        var answer = service().cancel(POTS);

        assertThat(answer).isEqualTo(new CancelClassResponse(POTS, ClassStatus.CANCELLED, 6, 2));
        assertThat(found.getStatus()).isEqualTo(ClassStatus.CANCELLED);
        assertThat(found.getCancelledAt()).isEqualTo(NOW);
        var order = inOrder(hooks, classes);
        order.verify(hooks).beforeClassCancelled(any(), eq(NOW), eq(MIRA));
        order.verify(classes).saveAndFlush(found);
    }

    @ParameterizedTest
    @CsvSource({"-1, class-started", "0, class-started", "1, ''"})
    @DisplayName("AC-31.3 cancelling stops at the start")
    void should_stopCancellingAtTheStart(int secondsToStart, String refusal) {
        stored(NOW.plusSeconds(secondsToStart), 1, 0, ClassStatus.SCHEDULED);

        if (refusal.isEmpty()) {
            assertThat(service().cancel(POTS).cancelledBookings()).isOne();
        } else {
            assertThatThrownBy(() -> service().cancel(POTS))
                    .satisfies(thrown -> assertThat(typeOf(thrown)).isEqualTo(refusal));
            verifyNoInteractions(hooks);
        }
    }

    @Test
    @DisplayName("NFR-05 cancelling a Cancelled class does nothing; someone who is no longer staff is refused")
    void should_cancelOnceAndForStaffOnly() {
        stored(Instant.parse("2027-01-16T15:00:00Z"), 0, 0, ClassStatus.CANCELLED);

        assertThat(service().cancel(POTS)).isEqualTo(new CancelClassResponse(POTS, ClassStatus.CANCELLED, 0, 0));

        when(staff.lockCaller(MIRA)).thenReturn(false);
        assertThatThrownBy(() -> service().cancel(POTS)).isInstanceOf(AccessDeniedException.class);
        verifyNoInteractions(hooks);
        verify(classes, never()).saveAndFlush(any());
    }
}
