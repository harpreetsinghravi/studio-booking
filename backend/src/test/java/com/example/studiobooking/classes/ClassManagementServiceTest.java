package com.example.studiobooking.classes;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.TeachingStaff;
import com.example.studiobooking.accounts.dto.TeacherAssignment;
import com.example.studiobooking.common.error.FieldErrorItem;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.time.StudioTime;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

@ExtendWith(MockitoExtension.class)
class ClassManagementServiceTest {

    private static final UUID MIRA = UUID.randomUUID();
    private static final Instant NOW = Instant.parse("2027-01-04T15:00:00Z");

    @Mock
    ClassRepository classes;

    @Mock
    TeachingStaff staff;

    private ClassManagementService service() {
        var studio = new StudioTime(ZoneId.of("America/New_York"));
        return new ClassManagementService(
                classes, staff, new ClassViews(studio), studio, Clock.fixed(NOW, ZoneOffset.UTC));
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
}
