package com.example.studiobooking.auth;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Web slice: the reset request. Public, CSRF-protected, and it only ever judges the address's form. */
@WebMvcTest(PasswordResetController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class PasswordResetControllerTest {

    private static final String URL = "/api/v1/auth/password-resets";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    PasswordResetRequests requests;

    @Test
    @DisplayName("AC-06.1 a request answers 202 with an empty body, signed in or not")
    void should_accept() throws Exception {
        mvc.perform(post(URL)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"ana@example.com\"}"))
                .andExpect(status().isAccepted())
                .andExpect(content().string(""));
        mvc.perform(post(URL)
                        .with(csrf())
                        .with(TestPrincipals.teacher())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"mira@example.com\"}"))
                .andExpect(status().isAccepted());

        verify(requests).accept("ana@example.com");
        verify(requests).accept("mira@example.com");
    }

    @Test
    @DisplayName("FR-20 a missing, malformed, too long or control-character address, or an extra property, is 400")
    void should_validate() throws Exception {
        for (var body : new String[] {
            "{}",
            "{\"email\":\"\"}",
            "{\"email\":\"ana@\"}",
            "{\"email\":\"an\\u0000a@example.com\"}",
            "{\"email\":\"" + "a".repeat(250) + "@example.com\"}",
            "{\"email\":\"ana@example.com\",\"accountId\":\"x\"}"
        }) {
            mvc.perform(post(URL)
                            .with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(body))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(requests);
    }

    @Test
    @DisplayName("T-2 without a CSRF token the request is refused, with the security headers")
    void should_requireCsrf() throws Exception {
        mvc.perform(post(URL).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"ana@example.com\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("X-Frame-Options", "DENY"));
        verifyNoInteractions(requests);
    }
}
