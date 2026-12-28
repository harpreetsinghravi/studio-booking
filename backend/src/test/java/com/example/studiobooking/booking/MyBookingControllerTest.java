package com.example.studiobooking.booking;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.classes.ClassStatus;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Web slice of the customer's booking endpoints: access per role, CSRF, validation and each refusal's shape. */
@WebMvcTest(MyBookingController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class MyBookingControllerTest {

    private static final UUID CLASS = UUID.fromString("0192f0a0-0000-7000-8000-000000000002");
    private static final UUID BOOKING = UUID.fromString("0192f0a0-0000-7000-8000-000000000003");
    private static final String VALID = "{\"classId\":\"" + CLASS + "\"}";
    private static final String STATE = "/api/v1/me/class-states/" + CLASS;

    @Autowired
    MockMvc mvc;

    @MockitoBean
    CustomerBookings bookings;

    /** A signed-in customer whose changes name their own account, as the page sends them (ADR-009). */
    private static RequestPostProcessor customer() {
        var id = UUID.randomUUID();
        var signedIn = TestPrincipals.as(id, Role.CUSTOMER);
        return request -> {
            request.addHeader("X-Account-Id", id.toString());
            return signedIn.postProcessRequest(request);
        };
    }

    private static MockHttpServletRequestBuilder book(String body) {
        return post("/api/v1/me/bookings")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    private static MyBooking booking() {
        var start = Instant.parse("2027-01-16T15:00:00Z");
        return new MyBooking(
                BOOKING,
                new ClassRef(
                        CLASS,
                        "Pinch pots",
                        start,
                        start.plusSeconds(7200),
                        "Mira Chen",
                        ClassStatus.SCHEDULED,
                        Instant.parse("2027-01-16T13:00:00Z")),
                BookingStatus.CONFIRMED,
                BookingSource.SELF,
                Instant.parse("2027-01-04T15:00:00Z"),
                start.minusSeconds(86_400),
                true,
                null,
                null);
    }

    @Test
    @DisplayName("AC-18.1 a customer gets 201 with Location and the booking")
    void should_book() throws Exception {
        when(bookings.book(CLASS)).thenReturn(booking());

        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "http://localhost/api/v1/me/bookings/" + BOOKING))
                .andExpect(jsonPath("$.status").value("CONFIRMED"))
                .andExpect(jsonPath("$.classInfo.title").value("Pinch pots"))
                .andExpect(jsonPath("$.cancelBy").value("2027-01-15T15:00:00Z"))
                .andExpect(jsonPath("$.cancellableOnline").value(true));
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "{}",
                "{\"classId\":null}",
                "{\"classId\":\"pots\"}",
                "{\"classId\":\"1-1-1-1-1\"}",
                "{\"classId\":7}",
                "{\"classId\":\"0192f0a0-0000-7000-8000-000000000002\",\"customerId\":\"0192f0a0-0000-7000-8000-000000000009\"}",
                "[]",
                "not json"
            })
    @DisplayName("AC-18.8 a missing or odd class id, or any other property such as a customer, is 400")
    void should_refuseBadInput(String body) throws Exception {
        mvc.perform(book(body).with(customer()).with(csrf())).andExpect(status().isBadRequest());

        verifyNoInteractions(bookings);
    }

    @Test
    @DisplayName("AC-18.3 NFR-13 a visitor gets 401 and staff get 403; no CSRF token is 403")
    void should_refuseOthers() throws Exception {
        mvc.perform(book(VALID).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(get(STATE)).andExpect(status().isUnauthorized());
        for (var staff : new org.springframework.test.web.servlet.request.RequestPostProcessor[] {
            TestPrincipals.teacher(), TestPrincipals.admin()
        }) {
            mvc.perform(book(VALID).with(staff).with(csrf())).andExpect(status().isForbidden());
            mvc.perform(get(STATE).with(staff)).andExpect(status().isForbidden());
        }
        mvc.perform(book(VALID).with(customer()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
        verifyNoInteractions(bookings);
    }

    @Test
    @DisplayName("AC-18.2 AC-19.1 the 409 answers carry existingId and waitlistOpen")
    void should_answerConflicts() throws Exception {
        when(bookings.book(CLASS))
                .thenThrow(
                        new AlreadyBookedException("You’re already booked for this class.", BOOKING),
                        new ClassFullException(false));

        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/already-booked"))
                .andExpect(jsonPath("$.existingId").value(BOOKING.toString()));
        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/class-full"))
                .andExpect(jsonPath("$.detail").value("This class has just filled up."))
                .andExpect(jsonPath("$.waitlistOpen").value(false));
    }

    @Test
    @DisplayName("AC-18.5 FR-30 a business refusal is 422 and an ended session 401")
    void should_answerRefusals() throws Exception {
        when(bookings.book(CLASS))
                .thenThrow(
                        new BusinessRuleException("class-started", "This class has already started."),
                        new SessionEndedException());

        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/class-started"));
        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/session-ended"));
    }

    @Test
    @DisplayName("ADR-001 a lock that stays busy is 503 busy with Retry-After")
    void should_answerBusy() throws Exception {
        when(bookings.book(CLASS)).thenThrow(new CannotAcquireLockException("lock timeout"));

        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "2"))
                .andExpect(jsonPath("$.type").value("https://example.com/problems/busy"));
    }

    @ParameterizedTest
    @CsvSource({
        "uq_bookings_class_customer_confirmed, already-booked",
        "ck_classes_confirmed_within_capacity, class-full",
        "uq_something_else, conflict"
    })
    @DisplayName("FR-29 FR-27 if the database refuses what the rules let through, the answer is the same")
    void should_mapTheBackstopConstraints(String constraint, String type) throws Exception {
        when(bookings.book(CLASS))
                .thenThrow(new DataIntegrityViolationException(
                        "refused",
                        new ConstraintViolationException("refused", new SQLException("x", "23505"), constraint)));

        mvc.perform(book(VALID).with(customer()).with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/" + type));
    }

    @Test
    @DisplayName("FR-33 the class state is the caller's booking or two nulls; no such class is 404")
    void should_readTheState() throws Exception {
        when(bookings.stateFor(CLASS))
                .thenReturn(new MyClassState(CLASS, null, null))
                .thenThrow(new NotFoundException("This class doesn’t exist. It may have been removed."));

        mvc.perform(get(STATE).with(customer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.booking").value((Object) null))
                .andExpect(jsonPath("$.waitlistEntry").value((Object) null));
        mvc.perform(get(STATE).with(customer())).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/me/class-states/pots").with(customer())).andExpect(status().isNotFound());
        verifyNoMore();
    }

    @Test
    @DisplayName("AC-20.3 the list is a page; scope is required and page and size are bounded (K11)")
    void should_listMyItems() throws Exception {
        when(bookings.items(MyItemScope.UPCOMING, 0, 20))
                .thenReturn(new PageResponse<>(List.of(), new PageResponse.PageMetadata(0, 20, 0, 0)));
        var items = "/api/v1/me/booking-items";

        mvc.perform(get(items + "?scope=UPCOMING").with(customer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isEmpty())
                .andExpect(jsonPath("$.page.totalElements").value(0));
        for (var query : new String[] {
            "",
            "?scope=",
            "?scope=ALL",
            "?scope=PAST&page=-1",
            "?scope=PAST&size=0",
            "?scope=PAST&size=101",
            "?scope=PAST&page=2147483647&size=100"
        }) {
            mvc.perform(get(items + query).with(customer())).andExpect(status().isBadRequest());
        }
        mvc.perform(get(items + "?scope=PAST")).andExpect(status().isUnauthorized());
        mvc.perform(get(items + "?scope=PAST").with(TestPrincipals.teacher())).andExpect(status().isForbidden());
        mvc.perform(get(items + "?scope=PAST").with(TestPrincipals.admin())).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("AC-20.4 AC-21.4 one booking: 200, or the same 404 for an unknown, foreign or odd id")
    void should_readAndCancelOne() throws Exception {
        var one = "/api/v1/me/bookings/" + BOOKING;
        when(bookings.one(BOOKING)).thenReturn(booking()).thenThrow(BookingIds.notFound());
        when(bookings.cancel(BOOKING))
                .thenReturn(booking())
                .thenThrow(new TooLateToCancelException("(212) 555-0147"), new NotConfirmedException());

        mvc.perform(get(one).with(customer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(BOOKING.toString()));
        mvc.perform(get(one).with(customer()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.detail").value("This booking doesn’t exist."));
        for (var odd : new String[] {"pots", "1-1-1-1-1"}) {
            mvc.perform(get("/api/v1/me/bookings/" + odd).with(customer())).andExpect(status().isNotFound());
            mvc.perform(post("/api/v1/me/bookings/" + odd + "/cancel")
                            .with(customer())
                            .with(csrf()))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(post(one + "/cancel").with(customer()).with(csrf())).andExpect(status().isOk());
        mvc.perform(post(one + "/cancel").with(customer()).with(csrf()))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/too-late-to-cancel"))
                .andExpect(jsonPath("$.detail").value("Too late to cancel online. Please contact the studio."))
                .andExpect(jsonPath("$.studioPhone").value("(212) 555-0147"));
        mvc.perform(post(one + "/cancel").with(customer()).with(csrf()))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/booking-not-confirmed"));
    }

    @Test
    @DisplayName("NFR-13 cancelling needs a customer and a CSRF token")
    void should_refuseOtherCancellers() throws Exception {
        var cancel = "/api/v1/me/bookings/" + BOOKING + "/cancel";

        mvc.perform(post(cancel).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(post(cancel).with(TestPrincipals.teacher()).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(post(cancel).with(customer())).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/me/bookings/" + BOOKING).with(TestPrincipals.admin()))
                .andExpect(status().isForbidden());

        verifyNoInteractions(bookings);
    }

    private void verifyNoMore() {
        org.mockito.Mockito.verify(bookings, org.mockito.Mockito.times(2)).stateFor(CLASS);
        org.mockito.Mockito.verify(bookings, org.mockito.Mockito.never()).book(any());
    }
}
