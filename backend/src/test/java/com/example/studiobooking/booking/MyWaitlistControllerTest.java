package com.example.studiobooking.booking;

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
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.sql.SQLException;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Web slice of the customer's waitlist endpoints: access per role, CSRF, validation and each refusal's shape. */
@WebMvcTest(MyWaitlistController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class MyWaitlistControllerTest {

    private static final UUID CLASS = UUID.fromString("0192f0a0-0000-7000-8000-000000000002");
    private static final UUID ENTRY = UUID.fromString("0192f0a0-0000-7000-8000-000000000003");
    private static final String VALID = "{\"classId\":\"" + CLASS + "\"}";
    private static final String ALL = "/api/v1/me/waitlist-entries";
    private static final String ONE = ALL + "/" + ENTRY;

    @Autowired
    MockMvc mvc;

    @MockitoBean
    Waitlist waitlist;

    /** A signed-in customer whose changes name their own account, as the page sends them (ADR-009). */
    private static RequestPostProcessor customer() {
        var id = UUID.randomUUID();
        var signedIn = TestPrincipals.as(id, Role.CUSTOMER);
        return request -> {
            request.addHeader("X-Account-Id", id.toString());
            return signedIn.postProcessRequest(request);
        };
    }

    private static MockHttpServletRequestBuilder join(String body) {
        return post(ALL).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private static MyWaitlistEntry entry() {
        var start = Instant.parse("2027-01-16T15:00:00Z");
        return new MyWaitlistEntry(
                ENTRY,
                new ClassRef(
                        CLASS,
                        "Pinch pots",
                        start,
                        start.plusSeconds(7200),
                        "Mira Chen",
                        ClassStatus.SCHEDULED,
                        Instant.parse("2027-01-16T13:00:00Z")),
                WaitlistStatus.WAITING,
                true,
                2,
                Instant.parse("2027-01-04T15:00:00Z"),
                null,
                null);
    }

    @Test
    @DisplayName("AC-26.2 joining is 201 with Location; the entry is read and left")
    void should_answer() throws Exception {
        when(waitlist.join(CLASS)).thenReturn(entry());
        when(waitlist.one(ENTRY)).thenReturn(entry());
        when(waitlist.leave(ENTRY)).thenReturn(entry());

        mvc.perform(join(VALID).with(customer()).with(csrf()))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "http://localhost" + ONE))
                .andExpect(jsonPath("$.status").value("WAITING"))
                .andExpect(jsonPath("$.position").value(2))
                .andExpect(jsonPath("$.endedAt").value((Object) null));
        mvc.perform(get(ONE).with(customer()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.classInfo.title").value("Pinch pots"));
        mvc.perform(post(ONE + "/leave").with(customer()).with(csrf())).andExpect(status().isOk());
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "{}",
                "{\"classId\":null}",
                "{\"classId\":\"pots\"}",
                "{\"classId\":\"1-1-1-1-1\"}",
                "{\"classId\":\"0192f0a0-0000-7000-8000-000000000002\",\"customerId\":\"0192f0a0-0000-7000-8000-000000000009\"}",
                "not json"
            })
    @DisplayName("AC-26.8 a missing or odd class id, or any other property such as a customer, is 400")
    void should_refuseBadInput(String body) throws Exception {
        mvc.perform(join(body).with(customer()).with(csrf())).andExpect(status().isBadRequest());

        verifyNoInteractions(waitlist);
    }

    @Test
    @DisplayName("AC-26.7 NFR-13 a visitor gets 401, staff 403, and a missing CSRF token 403")
    void should_refuseOthers() throws Exception {
        mvc.perform(join(VALID).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(get(ONE)).andExpect(status().isUnauthorized());
        mvc.perform(post(ONE + "/leave").with(csrf())).andExpect(status().isUnauthorized());
        for (var staff : new RequestPostProcessor[] {TestPrincipals.teacher(), TestPrincipals.admin()}) {
            mvc.perform(join(VALID).with(staff).with(csrf())).andExpect(status().isForbidden());
            mvc.perform(get(ONE).with(staff)).andExpect(status().isForbidden());
            mvc.perform(post(ONE + "/leave").with(staff).with(csrf())).andExpect(status().isForbidden());
        }
        mvc.perform(join(VALID).with(customer())).andExpect(status().isForbidden());
        mvc.perform(post(ONE + "/leave").with(customer())).andExpect(status().isForbidden());

        verifyNoInteractions(waitlist);
    }

    @Test
    @DisplayName("AC-27.3 an unknown, foreign or odd entry id is 404; a refused leave is 422")
    void should_answerRefusals() throws Exception {
        when(waitlist.one(ENTRY)).thenThrow(WaitlistEntryIds.notFound());
        when(waitlist.leave(ENTRY)).thenThrow(new BusinessRuleException("entry-not-waiting", "gone"));

        mvc.perform(get(ONE).with(customer()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.detail").value("This waitlist entry doesn’t exist."));
        for (var odd : new String[] {"pots", "1-1-1-1-1", "0192f0a0a-000-7000-8000-00000000000a"}) {
            mvc.perform(get(ALL + "/" + odd).with(customer())).andExpect(status().isNotFound());
            mvc.perform(post(ALL + "/" + odd + "/leave").with(customer()).with(csrf()))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(post(ONE + "/leave").with(customer()).with(csrf()))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/entry-not-waiting"));
    }

    @Test
    @DisplayName("FR-29 if the database refuses a second entry, the answer is already-waiting")
    void should_mapTheBackstopConstraint() throws Exception {
        when(waitlist.join(CLASS))
                .thenThrow(new DataIntegrityViolationException(
                        "refused",
                        new ConstraintViolationException(
                                "refused",
                                new SQLException("x", "23505"),
                                "uq_waitlist_entries_class_customer_waiting")));

        mvc.perform(join(VALID).with(customer()).with(csrf()))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/already-waiting"));
    }
}
