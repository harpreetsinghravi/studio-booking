package com.example.studiobooking.classes;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.FieldErrorItem;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Web slice of the staff endpoints: access per role, CSRF, status, headers and what reaches the service. */
@WebMvcTest(StaffClassController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class StaffClassControllerTest {

    private static final UUID TEACHER = UUID.fromString("0192f0a0-0000-7000-8000-000000000001");
    private static final String VALID = """
            {"title":"Pinch pots","description":"Make small bowls by hand.","startLocal":"2027-01-16T10:00",
             "durationMinutes":120,"teacherId":"0192f0a0-0000-7000-8000-000000000001","capacity":6}""";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    ClassManagementService management;

    private static MockHttpServletRequestBuilder create(String body) {
        return post("/api/v1/staff/classes")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    private static StaffClass pots() {
        var start = Instant.parse("2027-01-16T15:00:00Z");
        return new StaffClass(
                UUID.fromString("0192f0a0-0000-7000-8000-000000000002"),
                "Pinch pots",
                "Make small bowls by hand.",
                start,
                "2027-01-16T10:00",
                start.plusSeconds(7200),
                120,
                TEACHER,
                "Mira Chen",
                6,
                null,
                ClassStatus.SCHEDULED,
                0,
                0,
                false,
                false,
                false,
                start.minusSeconds(7200),
                null,
                Instant.EPOCH,
                Instant.EPOCH,
                0);
    }

    @Test
    @DisplayName("AC-08.1 a teacher and an admin get 201 with Location and ETag")
    void should_create() throws Exception {
        when(management.create(any(), anyList())).thenReturn(pots());

        for (var actor : List.of(TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(create(VALID).with(actor).with(csrf()))
                    .andExpect(status().isCreated())
                    .andExpect(header().string(
                                    "Location",
                                    "http://localhost/api/v1/staff/classes/0192f0a0-0000-7000-8000-000000000002"))
                    .andExpect(header().string("ETag", "\"0\""))
                    .andExpect(jsonPath("$.teacherName").value("Mira Chen"));
        }
    }

    @Test
    @DisplayName("AC-08.3 the field errors reach the service, one per field, to be answered with the start's")
    void should_passFieldErrorsOn() throws Exception {
        when(management.create(any(), anyList())).thenReturn(pots());

        mvc.perform(create(VALID.replace("Pinch pots", "Ab").replace("120", "20"))
                .with(TestPrincipals.teacher())
                .with(csrf()));

        verify(management)
                .create(
                        any(),
                        argThat(errors -> errors.stream()
                                .map(FieldErrorItem::field)
                                .sorted()
                                .toList()
                                .equals(List.of("durationMinutes", "title"))));
    }

    @Test
    @DisplayName("AC-08.6 a customer gets 403, a visitor 401, and nothing reaches the service")
    void should_refuseNonStaff() throws Exception {
        mvc.perform(create(VALID).with(TestPrincipals.customer()).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(create(VALID).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/staff/teachers").with(TestPrincipals.customer()))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/staff/teachers")).andExpect(status().isUnauthorized());
        verifyNoInteractions(management);
    }

    @Test
    @DisplayName("NFR-11 creating a class without the CSRF token is refused")
    void should_wantTheCsrfToken() throws Exception {
        mvc.perform(create(VALID).with(TestPrincipals.teacher()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
        verifyNoInteractions(management);
    }

    @Test
    @DisplayName("AC-08.5 staff read the teacher list")
    void should_listTeachers() throws Exception {
        when(management.teachers()).thenReturn(new TeacherList(List.of()));

        mvc.perform(get("/api/v1/staff/teachers").with(TestPrincipals.teacher()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());
    }
}
