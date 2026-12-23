package com.example.studiobooking.auth;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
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

/** Web slice: who may call sign-up and resend, and what the limit answers. Field rules: SignUpIT. */
@WebMvcTest(RegistrationController.class)
@Import({
    TestSecurityImports.class,
    ProblemSecurityHandlers.class,
    com.example.studiobooking.accounts.PasswordPolicy.class
})
class RegistrationControllerTest {

    private static final String SIGN_UP = "/api/v1/auth/sign-up";
    private static final String RESEND = "/api/v1/auth/email-confirmations/resend";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    CustomerRegistration registration;

    private static MockHttpServletRequestBuilder signUp() {
        return post(SIGN_UP)
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"name":"Eve Novak","email":"eve@example.com","password":"kiln-glaze-22xq",
                         "adultConfirmed":false}""".replace("false", "true"));
    }

    @Test
    @DisplayName("FR-81 sign-up is for visitors only: every signed-in role is refused")
    void should_refuseSignedInCallers() throws Exception {
        for (var actor :
                java.util.List.of(TestPrincipals.customer(), TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(signUp().with(actor))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.type").value("https://example.com/problems/forbidden"));
        }
        verifyNoInteractions(registration);
    }

    @Test
    @DisplayName("AC-15.1 a visitor's sign-up answers 201 with the profile's location")
    void should_answerCreated() throws Exception {
        var id = UUID.randomUUID();
        when(registration.signUp(any(), any())).thenReturn(new SignUpResponse(id, AccountStatus.UNCONFIRMED));

        mvc.perform(signUp())
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/v1/me/profile"))
                .andExpect(jsonPath("$.id").value(id.toString()));
    }

    @Test
    @DisplayName("NFR-12 over the per-IP limit: 429 with Retry-After")
    void should_answerRateLimited() throws Exception {
        when(registration.signUp(any(), any())).thenThrow(new RateLimitedException(120));
        doThrow(new RateLimitedException(60)).when(registration).resend(any(), any(), any());

        mvc.perform(signUp()).andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "120"));
        mvc.perform(post(RESEND).with(csrf()))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "60"));
    }

    @Test
    @DisplayName("FR-14 a customer or a visitor may ask for a new link; staff may not")
    void should_limitResendToCustomersAndVisitors() throws Exception {
        var id = UUID.randomUUID();
        mvc.perform(post(RESEND).with(csrf())).andExpect(status().isAccepted());
        mvc.perform(post(RESEND)
                        .with(csrf())
                        .with(TestPrincipals.as(id, com.example.studiobooking.accounts.Role.CUSTOMER)))
                .andExpect(status().isAccepted());
        verify(registration).resend(null, null, "127.0.0.1");
        verify(registration).resend(null, id, "127.0.0.1");

        for (var actor : java.util.List.of(TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(post(RESEND).with(csrf()).with(actor)).andExpect(status().isForbidden());
        }
    }
}
