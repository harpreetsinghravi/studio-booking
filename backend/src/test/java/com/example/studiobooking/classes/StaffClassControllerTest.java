package com.example.studiobooking.classes;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.FieldErrorItem;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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

    private static final String ONE = "/api/v1/staff/classes/0192f0a0-0000-7000-8000-000000000002";
    private static final UUID POTS = UUID.fromString("0192f0a0-0000-7000-8000-000000000002");

    private static MockHttpServletRequestBuilder update(String ifMatch, String body) {
        var request = put(ONE).contentType(MediaType.APPLICATION_JSON).content(body);
        return ifMatch == null ? request : request.header("If-Match", ifMatch);
    }

    @Test
    @DisplayName("AC-11.1 staff read a page of the list; AC-11.4 a customer gets 403 and a visitor 401")
    void should_listForStaffOnly() throws Exception {
        when(management.list(ClassPeriod.RECENT, null, 0, 20))
                .thenReturn(new PageResponse<>(List.of(), new PageResponse.PageMetadata(0, 20, 0, 0)));
        var list = "/api/v1/staff/classes?period=RECENT";

        for (var actor : List.of(TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(get(list).with(actor))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content").isArray())
                    .andExpect(jsonPath("$.page.size").value(20));
        }
        mvc.perform(get(list).with(TestPrincipals.customer())).andExpect(status().isForbidden());
        mvc.perform(get(list)).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("AC-31.4 staff cancel a class; a customer gets 403, a visitor 401, and no CSRF token is 403")
    void should_cancelForStaffOnly() throws Exception {
        when(management.cancel(POTS)).thenReturn(new CancelClassResponse(POTS, ClassStatus.CANCELLED, 8, 2));
        var url = ONE + "/cancel";

        for (var actor : List.of(TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(post(url).with(actor).with(csrf()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("CANCELLED"))
                    .andExpect(jsonPath("$.cancelledBookings").value(8))
                    .andExpect(jsonPath("$.cancelledWaitlistEntries").value(2));
        }
        mvc.perform(post(url).with(TestPrincipals.customer()).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(post(url).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(post(url).with(TestPrincipals.teacher())).andExpect(status().isForbidden());
        verify(management, times(2)).cancel(POTS);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "",
                "?period=",
                "?period=PAST",
                "?period=upcoming",
                "?period=UPCOMING&page=-1",
                "?period=UPCOMING&page=one",
                "?period=UPCOMING&page=99999999999",
                "?period=UPCOMING&page=2147483647&size=100",
                "?period=UPCOMING&size=0",
                "?period=UPCOMING&size=101",
                "?period=UPCOMING&teacherId=mira",
                "?period=UPCOMING&teacherId=",
                "?period=UPCOMING&teacherId=1-1-1-1-1"
            })
    @DisplayName("AC-11.1 a missing or wrong period, a page or size out of bounds and an id that is none answer 400")
    void should_refuseABadPage(String query) throws Exception {
        mvc.perform(get("/api/v1/staff/classes" + query).with(TestPrincipals.teacher()))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(management);
    }

    @Test
    @DisplayName("AC-13.1 one class is read with its ETag")
    void should_readOne() throws Exception {
        when(management.get(POTS)).thenReturn(pots());

        mvc.perform(get(ONE).with(TestPrincipals.teacher()))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"0\""))
                .andExpect(jsonPath("$.description").value("Make small bowls by hand."));
    }

    @Test
    @DisplayName("AC-12.2 an edit with If-Match answers 200 with the new ETag")
    void should_update() throws Exception {
        when(management.update(eq(POTS), eq(3L), any(), anyList())).thenReturn(pots());

        mvc.perform(update("\"3\"", VALID).with(TestPrincipals.admin()).with(csrf()))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"0\""));
    }

    @Test
    @DisplayName("AC-12.2 without If-Match an edit answers 428, with one that can't match 412")
    void should_wantIfMatch() throws Exception {
        mvc.perform(update(null, VALID).with(TestPrincipals.teacher()).with(csrf()))
                .andExpect(status().isPreconditionRequired())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/if-match-required"));
        for (var bad : List.of("3", "*", "\"abc\"", "\"99999999999999999999\"", "\"" + "1".repeat(2000) + "\"")) {
            mvc.perform(update(bad, VALID).with(TestPrincipals.teacher()).with(csrf()))
                    .andExpect(status().isPreconditionFailed());
        }
        verifyNoInteractions(management);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "{",
                "[]",
                "{\"capacity\":\"many\"}",
                "{\"durationMinutes\":90.5}",
                "{\"teacherId\":\"mira\"}",
                "{\"confirmedCount\":0}"
            })
    @DisplayName("AC-12.2 an edit that can't be read, has wrong types or an unknown property answers 400")
    void should_refuseAnUnreadableEdit(String body) throws Exception {
        mvc.perform(update("\"0\"", body).with(TestPrincipals.teacher()).with(csrf()))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(management);
    }

    @Test
    @DisplayName("AC-14.1 a deletion answers 204; an id that isn't one answers 404 everywhere")
    void should_delete() throws Exception {
        mvc.perform(delete(ONE).with(TestPrincipals.teacher()).with(csrf())).andExpect(status().isNoContent());
        verify(management).delete(POTS);

        var wrong = "/api/v1/staff/classes/" + "x".repeat(2000);
        mvc.perform(get(wrong).with(TestPrincipals.teacher())).andExpect(status().isNotFound());
        mvc.perform(delete(wrong).with(TestPrincipals.teacher()).with(csrf())).andExpect(status().isNotFound());
        mvc.perform(put(wrong)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID)
                        .header("If-Match", "\"0\"")
                        .with(TestPrincipals.teacher())
                        .with(csrf()))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("AC-12.5 AC-14.3 AC-13.3 a customer and a visitor can't read, edit or delete a class")
    void should_refuseNonStaffOnOneClass() throws Exception {
        mvc.perform(get(ONE).with(TestPrincipals.customer())).andExpect(status().isForbidden());
        mvc.perform(get(ONE)).andExpect(status().isUnauthorized());
        mvc.perform(update("\"0\"", VALID).with(TestPrincipals.customer()).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(update("\"0\"", VALID).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(delete(ONE).with(TestPrincipals.customer()).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(delete(ONE).with(csrf())).andExpect(status().isUnauthorized());
        verifyNoInteractions(management);
    }

    @Test
    @DisplayName("NFR-11 an edit or deletion without the CSRF token is refused")
    void should_wantTheCsrfTokenToChange() throws Exception {
        mvc.perform(update("\"0\"", VALID).with(TestPrincipals.teacher()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
        mvc.perform(delete(ONE).with(TestPrincipals.teacher())).andExpect(status().isForbidden());
        verifyNoInteractions(management);
    }
}
