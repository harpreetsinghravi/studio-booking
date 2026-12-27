package com.example.studiobooking.booking;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.BusinessRuleException;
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
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Web slice of the roster and the staff cancellation: access per role, CSRF and each refusal's shape. */
@WebMvcTest(StaffBookingController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class StaffBookingControllerTest {

    private static final UUID ID = UUID.fromString("0192f0a0-0000-7000-8000-000000000003");
    private static final String ROSTER = "/api/v1/staff/classes/" + ID + "/roster";
    private static final String CANCEL = "/api/v1/staff/bookings/" + ID + "/cancel";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    ClassRosters rosters;

    @MockitoBean
    StaffBookings bookings;

    @MockitoBean
    ClassWaitlist waitlist;

    @MockitoBean
    Attendance attendance;

    @Test
    @DisplayName("AC-22.3 AC-23.3 visitors get 401, customers 403, and a cancel without a CSRF token 403")
    void should_refuseOthers() throws Exception {
        mvc.perform(get(ROSTER)).andExpect(status().isUnauthorized());
        mvc.perform(post(CANCEL).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(get(ROSTER).with(TestPrincipals.customer())).andExpect(status().isForbidden());
        mvc.perform(post(CANCEL).with(TestPrincipals.customer()).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(post(CANCEL).with(TestPrincipals.teacher())).andExpect(status().isForbidden());

        verifyNoInteractions(rosters, bookings);
    }

    @Test
    @DisplayName("AC-23.1 teachers and admins cancel; the refusals and busy keep their shapes")
    void should_cancel() throws Exception {
        var at = Instant.parse("2027-01-04T15:00:00Z");
        var cancelled =
                new StaffBooking(ID, ID, null, BookingStatus.CANCELLED_BY_STAFF, BookingSource.SELF, at, at, at);
        when(bookings.cancel(ID))
                .thenReturn(cancelled, cancelled)
                .thenThrow(
                        new BusinessRuleException("class-started", "This class has already started."),
                        BookingIds.notFound(),
                        new CannotAcquireLockException("lock timeout"));

        for (var staff : new RequestPostProcessor[] {TestPrincipals.teacher(), TestPrincipals.admin()}) {
            mvc.perform(post(CANCEL).with(staff).with(csrf()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("CANCELLED_BY_STAFF"));
        }
        mvc.perform(post(CANCEL).with(TestPrincipals.teacher()).with(csrf()))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/class-started"));
        mvc.perform(post(CANCEL).with(TestPrincipals.teacher()).with(csrf())).andExpect(status().isNotFound());
        mvc.perform(post(CANCEL).with(TestPrincipals.teacher()).with(csrf()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "2"));
        mvc.perform(post("/api/v1/staff/bookings/pots/cancel")
                        .with(TestPrincipals.teacher())
                        .with(csrf()))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("AC-22.2 an empty roster is an empty list; an odd class id is 404")
    void should_readARoster() throws Exception {
        var at = Instant.parse("2027-01-16T15:00:00Z");
        var info = new com.example.studiobooking.classes.StaffClassListItem(
                ID,
                "Pinch pots",
                at,
                "2027-01-16T10:00",
                120,
                "Mira Chen",
                6,
                0,
                0,
                null,
                com.example.studiobooking.classes.ClassStatus.SCHEDULED,
                false,
                at.minusSeconds(7200));
        when(rosters.of(ID)).thenReturn(new Roster(info, List.of(), new AttendanceWindow(at, at, false)));

        mvc.perform(get(ROSTER).with(TestPrincipals.teacher()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookings").isEmpty())
                .andExpect(jsonPath("$.classInfo.confirmedCount").value(0))
                .andExpect(jsonPath("$.attendanceWindow.open").value(false));
        mvc.perform(get("/api/v1/staff/classes/pots/roster").with(TestPrincipals.teacher()))
                .andExpect(status().isNotFound());
    }

    private static final String WAITLIST = "/api/v1/staff/classes/" + ID + "/waitlist";
    private static final String BOOK = "/api/v1/staff/classes/" + ID + "/bookings";
    private static final String PLACE = "/api/v1/staff/classes/" + ID + "/waitlist-entries";
    private static final String MARK = "/api/v1/staff/bookings/" + ID + "/attendance";

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, String body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    @Test
    @DisplayName("AC-24.6 AC-32.3 AC-33.6 visitors get 401, customers 403, a change without a CSRF token 403")
    void should_refuseOthersOnTheNewOperations() throws Exception {
        var changes = java.util.Map.of(
                BOOK, "{\"customerId\":\"" + ID + "\"}",
                PLACE, "{\"customerId\":\"" + ID + "\"}");
        mvc.perform(get(WAITLIST)).andExpect(status().isUnauthorized());
        mvc.perform(get(WAITLIST).with(TestPrincipals.customer())).andExpect(status().isForbidden());
        for (var change : changes.entrySet()) {
            mvc.perform(json(post(change.getKey()), change.getValue()).with(csrf()))
                    .andExpect(status().isUnauthorized());
            mvc.perform(json(post(change.getKey()), change.getValue())
                            .with(TestPrincipals.customer())
                            .with(csrf()))
                    .andExpect(status().isForbidden());
            mvc.perform(json(post(change.getKey()), change.getValue()).with(TestPrincipals.teacher()))
                    .andExpect(status().isForbidden());
        }
        var mark = "{\"value\":\"ATTENDED\"}";
        mvc.perform(json(put(MARK), mark).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(json(put(MARK), mark).with(TestPrincipals.customer()).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(json(put(MARK), mark).with(TestPrincipals.teacher())).andExpect(status().isForbidden());

        verifyNoInteractions(bookings, waitlist, attendance);
    }

    @Test
    @DisplayName("400 for a body without its value, with another type or an unknown property; 503 keeps its shape")
    void should_validateBodies() throws Exception {
        for (var body : new String[] {
            "{}", "{\"value\":null}", "{\"value\":0}", "{\"value\":\"LATE\"}", "{\"value\":\"ATTENDED\",\"by\":1}"
        }) {
            mvc.perform(json(put(MARK), body).with(TestPrincipals.admin()).with(csrf()))
                    .andExpect(status().isBadRequest());
        }
        for (var body :
                new String[] {"{}", "{\"customerId\":\"ana\"}", "{\"customerId\":\"" + ID + "\",\"force\":true}"}) {
            for (var path : new String[] {BOOK, PLACE}) {
                mvc.perform(json(post(path), body)
                                .with(TestPrincipals.teacher())
                                .with(csrf()))
                        .andExpect(status().isBadRequest());
            }
        }
        verifyNoInteractions(bookings, attendance);
        when(attendance.mark(ID, AttendanceValue.NO_SHOW)).thenThrow(new CannotAcquireLockException("lock"));
        mvc.perform(json(put(MARK), "{\"value\":\"NO_SHOW\"}")
                        .with(TestPrincipals.teacher())
                        .with(csrf()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "2"));
    }
}
