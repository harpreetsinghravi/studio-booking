package com.example.studiobooking.accounts;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Web slice of the profile endpoints: access per role, CSRF, the account header, validation and the ETag. */
@WebMvcTest(MyProfileController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class MyProfileControllerTest {

    private static final UUID ANA = UUID.fromString("0192f0a0-0000-7000-8000-000000000001");
    private static final String URI = "/api/v1/me/profile";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    CustomerProfiles profiles;

    private static MyProfile profile() {
        return new MyProfile(ANA, "Ana", "ana@example.com", null, AccountStatus.ACTIVE, null, Instant.EPOCH, 3);
    }

    private static MockHttpServletRequestBuilder save(String body) {
        return put(URI).header("X-Account-Id", ANA)
                .header("If-Match", "\"3\"")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    @Test
    @DisplayName("200 with the ETag of the version")
    void should_readWithAnETag() throws Exception {
        when(profiles.own()).thenReturn(profile());

        mvc.perform(get(URI).with(TestPrincipals.as(ANA, Role.CUSTOMER)))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"3\""))
                .andExpect(jsonPath("$.email").value("ana@example.com"));
    }

    @Test
    @DisplayName("Visitors 401, staff 403, a change without CSRF 403")
    void should_refuseOthers() throws Exception {
        mvc.perform(get(URI)).andExpect(status().isUnauthorized());
        mvc.perform(save("{\"name\":\"A\"}").with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(save("{\"name\":\"A\"}").with(TestPrincipals.as(ANA, Role.CUSTOMER)))
                .andExpect(status().isForbidden());
        verifyNoInteractions(profiles);
    }

    @ParameterizedTest
    @EnumSource(names = {"TEACHER", "ADMIN"})
    void should_refuseStaff(Role role) throws Exception {
        var id = UUID.randomUUID();
        mvc.perform(get(URI).with(TestPrincipals.as(id, role))).andExpect(status().isForbidden());
        mvc.perform(save("{\"name\":\"A\"}").with(TestPrincipals.as(id, role)).with(csrf()))
                .andExpect(status().isForbidden());
        verifyNoInteractions(profiles);
    }

    @Test
    @DisplayName("Another account 409, an empty name 400, a stale version 412, a locked row 503")
    void should_answerEachRefusal() throws Exception {
        var ana = TestPrincipals.as(ANA, Role.CUSTOMER);
        mvc.perform(put(URI).header("X-Account-Id", UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"A\"}")
                        .with(ana)
                        .with(csrf()))
                .andExpect(status().isConflict());
        mvc.perform(save("{\"name\":\"\"}").with(ana).with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("name"));
        when(profiles.correct(3, "A", null)).thenThrow(new PreconditionFailedException());
        mvc.perform(save("{\"name\":\"A\"}").with(ana).with(csrf())).andExpect(status().isPreconditionFailed());
        when(profiles.correct(3, "B", null)).thenThrow(new CannotAcquireLockException("held"));
        mvc.perform(save("{\"name\":\"B\"}").with(ana).with(csrf()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "2"));
    }
}
