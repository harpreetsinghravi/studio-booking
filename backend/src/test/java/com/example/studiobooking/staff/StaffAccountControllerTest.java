package com.example.studiobooking.staff;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.error.NotFoundException;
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
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Web slice: status codes, validation problem shape and access per role, with the service mocked (NFR-13). */
@WebMvcTest(StaffAccountController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class StaffAccountControllerTest {

    private static final String BASE = "/api/v1/admin/staff-accounts";
    private static final String VALID_BODY =
            "{\"name\":\"Mira Chen\",\"email\":\"mira@example.com\",\"role\":\"TEACHER\"}";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    StaffAccountService staff;

    private StaffAccountView mira() {
        return new StaffAccountView(
                UUID.fromString("0192f0a0-0000-7000-8000-000000000001"),
                "Mira Chen",
                "mira@example.com",
                StaffRole.TEACHER,
                StaffStatus.INVITED,
                Instant.parse("2027-01-04T09:00:00Z"),
                null,
                0L);
    }

    @Test
    @DisplayName("AC-02.6 nobody signed in: the staff list answers 401 as a problem with a correlation id")
    void should_return401ForAnonymous() throws Exception {
        mvc.perform(get(BASE))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("Content-Type", MediaType.APPLICATION_PROBLEM_JSON_VALUE))
                .andExpect(jsonPath("$.type").value("https://example.com/problems/unauthenticated"))
                .andExpect(jsonPath("$.correlationId").isNotEmpty());
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("AC-03.6 a teacher can neither list nor invite staff (403, no data)")
    void should_return403ForTeachers() throws Exception {
        mvc.perform(get(BASE).with(TestPrincipals.teacher()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/forbidden"));
        mvc.perform(post(BASE)
                        .with(TestPrincipals.teacher())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_BODY))
                .andExpect(status().isForbidden());
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("FR-81 a customer can't reach staff accounts either")
    void should_return403ForCustomers() throws Exception {
        mvc.perform(get(BASE).with(TestPrincipals.customer())).andExpect(status().isForbidden());
        mvc.perform(get(BASE + "/" + UUID.randomUUID()).with(TestPrincipals.customer()))
                .andExpect(status().isForbidden());
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("AC-03.1 an admin lists staff accounts with the paging shape of the contract")
    void should_listForAdmins() throws Exception {
        when(staff.list(0, 20, StaffSort.NAME_ASC, null))
                .thenReturn(new PageResponse<>(List.of(mira()), new PageResponse.PageMetadata(0, 20, 1, 1)));

        mvc.perform(get(BASE).with(TestPrincipals.admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].name").value("Mira Chen"))
                .andExpect(jsonPath("$.content[0].status").value("INVITED"))
                .andExpect(jsonPath("$.content[0].email").value("mira@example.com"))
                .andExpect(jsonPath("$.page.totalElements").value(1));
    }

    @Test
    @DisplayName("FR-74 the list takes the contract's status filter and sort values only")
    void should_validateListParameters() throws Exception {
        when(staff.list(1, 5, StaffSort.CREATED_AT_DESC, StaffStatus.ACTIVE))
                .thenReturn(new PageResponse<>(List.of(), new PageResponse.PageMetadata(1, 5, 0, 0)));

        mvc.perform(get(BASE + "?page=1&size=5&sort=createdAt,desc&status=ACTIVE")
                        .with(TestPrincipals.admin()))
                .andExpect(status().isOk());
        mvc.perform(get(BASE + "?sort=password,asc").with(TestPrincipals.admin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("sort"));
        mvc.perform(get(BASE + "?size=101").with(TestPrincipals.admin())).andExpect(status().isBadRequest());
        mvc.perform(get(BASE + "?status=LOCKED").with(TestPrincipals.admin())).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("AC-03.1 inviting answers 201 with Location and ETag")
    void should_inviteStaff() throws Exception {
        when(staff.invite(any())).thenReturn(mira());

        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_BODY))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "http://localhost" + BASE + "/" + mira().id()))
                .andExpect(header().string("ETag", "\"0\""))
                .andExpect(jsonPath("$.status").value("INVITED"));
        verify(staff).invite(eq(new InviteStaffRequest("Mira Chen", "mira@example.com", StaffRole.TEACHER)));
    }

    @Test
    @DisplayName("AC-03.5 an empty name and an email of 'mira@' are refused, each field with its message")
    void should_refuseInvalidFields() throws Exception {
        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\",\"email\":\"mira@\",\"role\":\"TEACHER\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/validation"))
                .andExpect(jsonPath("$.errors[?(@.field=='name')].message").value("Enter a name"))
                .andExpect(jsonPath("$.errors[?(@.field=='name')].code").value("required"))
                .andExpect(jsonPath("$.errors[?(@.field=='email')].message")
                        .value("Enter an email address like name@example.com"))
                .andExpect(jsonPath("$.errors[?(@.field=='email')].code").value("email"));
        verifyNoInteractions(staff);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "x@b",
                "x@localhost",
                "x@example.",
                "x@.com",
                "x@example.c",
                "x@[192.0.2.1]",
                "x..y@example.com",
                "ana@bücher.example",
                "aña@example.com"
            })
    @DisplayName("CR-1 an address to store needs a dotted domain and ASCII characters only: one 'email' error")
    void should_refuseAnAddressThatCannotBeStored(String email) throws Exception {
        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invitation(email)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors.length()").value(1))
                .andExpect(jsonPath("$.errors[0].field").value("email"))
                .andExpect(jsonPath("$.errors[0].code").value("email"))
                .andExpect(jsonPath("$.errors[0].message").value("Enter an email address like name@example.com"));
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("CR-1 a very long dotted address is refused like any other, not with a server error")
    void should_refuseAVeryLongAddress() throws Exception {
        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invitation("a@" + "a.".repeat(20_000) + "com")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[?(@.code=='email')].field").value("email"));
        verifyNoInteractions(staff);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "x@example.com",
                "x@mail.example.co.uk",
                "ana+1@example.com",
                "ana@xn--bcher-kva.example",
                "o'brien@example.com"
            })
    @DisplayName("CR-1 ordinary, plus-tagged and ASCII-form international addresses are accepted")
    void should_acceptAStorableAddress(String email) throws Exception {
        when(staff.invite(any())).thenReturn(mira());

        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invitation(email)))
                .andExpect(status().isCreated());
    }

    private static String invitation(String email) {
        return "{\"name\":\"Mira\",\"email\":\"" + email + "\",\"role\":\"TEACHER\"}";
    }

    @Test
    @DisplayName("FR-74 a role outside Teacher and Admin, a missing role or a password field are refused")
    void should_refuseBadRolesAndExtraFields() throws Exception {
        for (var body : List.of(
                "{\"name\":\"Mira\",\"email\":\"mira@example.com\",\"role\":\"CUSTOMER\"}",
                "{\"name\":\"Mira\",\"email\":\"mira@example.com\"}",
                "{\"name\":\"Mira\",\"email\":\"mira@example.com\",\"role\":\"TEACHER\",\"password\":\"x\"}",
                "{\"name\":\"Mira\",\"email\":\"mira@example.com\",\"role\":\"TEACHER\",\"status\":\"ACTIVE\"}",
                "not json")) {
            mvc.perform(post(BASE)
                            .with(TestPrincipals.admin())
                            .with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(body))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("T-2 inviting without a CSRF token answers 403 csrf-token")
    void should_requireCsrfToken() throws Exception {
        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_BODY))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("AC-03.4 an address already in use answers 409 email-in-use with the AC wording")
    void should_answer409WhenTheEmailIsInUse() throws Exception {
        when(staff.invite(any()))
                .thenThrow(new ConflictException("email-in-use", "This email address is already in use"));

        mvc.perform(post(BASE)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID_BODY))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/email-in-use"))
                .andExpect(jsonPath("$.detail").value("This email address is already in use"));
    }

    @Test
    @DisplayName("FR-74 one staff account comes with its ETag; an unknown or customer id answers 404")
    void should_getOneAndAnswer404WhenMissing() throws Exception {
        var found = mira();
        var missing = UUID.randomUUID();
        when(staff.get(found.id())).thenReturn(found);
        when(staff.get(missing)).thenThrow(new NotFoundException("This staff account doesn’t exist."));

        mvc.perform(get(BASE + "/" + found.id()).with(TestPrincipals.admin()))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"0\""))
                .andExpect(jsonPath("$.id").value(found.id().toString()));
        mvc.perform(get(BASE + "/" + missing).with(TestPrincipals.admin()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/not-found"));
        mvc.perform(get(BASE + "/not-a-uuid").with(TestPrincipals.admin())).andExpect(status().isBadRequest());
    }

    private static final String ONE = BASE + "/0192f0a0-0000-7000-8000-000000000001";
    private static final UUID MIRA = UUID.fromString("0192f0a0-0000-7000-8000-000000000001");

    @Test
    @DisplayName("AC-05.1 changing a role answers 200 with the new ETag")
    void should_changeARole() throws Exception {
        when(staff.changeRole(MIRA, 0, StaffRole.ADMIN)).thenReturn(mira());

        mvc.perform(put(ONE + "/role")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .header("If-Match", "\"0\"")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"0\""))
                .andExpect(jsonPath("$.id").value(MIRA.toString()));
    }

    @Test
    @DisplayName("AC-05.1 no If-Match is 428, a garbled one 412, a wrong or missing role 400")
    void should_validateRoleChanges() throws Exception {
        mvc.perform(put(ONE + "/role")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isPreconditionRequired())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/if-match-required"));
        mvc.perform(put(ONE + "/role")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .header("If-Match", "zero")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isPreconditionFailed());
        for (var body : new String[] {"{}", "{\"role\":\"CUSTOMER\"}", "{\"role\":\"ADMIN\",\"status\":\"ACTIVE\"}"}) {
            mvc.perform(put(ONE + "/role")
                            .with(TestPrincipals.admin())
                            .with(csrf())
                            .header("If-Match", "\"0\"")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(body))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("AC-05.3 a teacher, a customer and a visitor can change no role")
    void should_refuseRoleChangesByOthers() throws Exception {
        for (var actor : new RequestPostProcessor[] {TestPrincipals.teacher(), TestPrincipals.customer()}) {
            mvc.perform(put(ONE + "/role")
                            .with(actor)
                            .with(csrf())
                            .header("If-Match", "\"0\"")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"role\":\"ADMIN\"}"))
                    .andExpect(status().isForbidden());
        }
        mvc.perform(put(ONE + "/role")
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("AC-04.5 a teacher, a customer and a visitor can deactivate nobody")
    void should_refuseDeactivationByOthers() throws Exception {
        for (var actor : new RequestPostProcessor[] {TestPrincipals.teacher(), TestPrincipals.customer()}) {
            mvc.perform(post(ONE + "/deactivate").with(actor).with(csrf())).andExpect(status().isForbidden());
        }
        mvc.perform(post(ONE + "/deactivate").with(csrf())).andExpect(status().isUnauthorized());
        verifyNoInteractions(staff);
    }

    @Test
    @DisplayName("AC-04.2 deactivating answers 200; an unknown account is 404; CSRF is required")
    void should_deactivate() throws Exception {
        when(staff.deactivate(MIRA)).thenReturn(mira()).thenThrow(new NotFoundException("No such account."));

        mvc.perform(post(ONE + "/deactivate").with(TestPrincipals.admin()).with(csrf()))
                .andExpect(status().isOk());
        mvc.perform(post(ONE + "/deactivate").with(TestPrincipals.admin()).with(csrf()))
                .andExpect(status().isNotFound());
        mvc.perform(post(ONE + "/deactivate").with(TestPrincipals.admin())).andExpect(status().isForbidden());
    }
}
