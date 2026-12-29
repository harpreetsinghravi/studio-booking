package com.example.studiobooking.accounts;

import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.config.TestSecurityImports;
import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Web slice: the public emailed-link endpoints. The token is the only credential; CSRF still applies. */
@WebMvcTest(LinkController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class LinkControllerTest {

    private static final String TOKEN = "A".repeat(43);
    private static final String CHECKS = "/api/v1/auth/link-checks";
    private static final String SETS = "/api/v1/auth/password-sets";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    PasswordLinks links;

    @MockitoBean
    EmailChanges emailChanges;

    private static String json(String token, String password) {
        return "{\"token\":\"" + token + "\",\"newPassword\":\"" + password + "\"}";
    }

    @Test
    @DisplayName("AC-01.3 a valid link is reported with its purpose and expiry; anonymous callers are allowed")
    void should_checkALink() throws Exception {
        when(links.check(TOKEN))
                .thenReturn(new LinkCheckResponse(
                        LinkState.VALID,
                        LinkPurpose.SET_PASSWORD,
                        Instant.parse("2027-01-07T09:00:00Z"),
                        "mira@example.com"));

        mvc.perform(post(CHECKS)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + TOKEN + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("VALID"))
                .andExpect(jsonPath("$.purpose").value("SET_PASSWORD"))
                .andExpect(jsonPath("$.expiresAt").value("2027-01-07T09:00:00Z"))
                .andExpect(jsonPath("$.email").value("mira@example.com"));
    }

    @Test
    @DisplayName("FR-13 an unknown token is state INVALID, with no purpose and no expiry, never 404")
    void should_reportUnknownTokensAsInvalid() throws Exception {
        when(links.check(TOKEN)).thenReturn(LinkCheckResponse.invalid());

        mvc.perform(post(CHECKS)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + TOKEN + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("INVALID"))
                .andExpect(jsonPath("$.purpose").doesNotExist())
                .andExpect(jsonPath("$.expiresAt").doesNotExist())
                .andExpect(jsonPath("$.email").doesNotExist());
    }

    @Test
    @DisplayName("S-3 a token that is too short, too long or not base64url is refused before any lookup")
    void should_refuseMalformedTokens() throws Exception {
        for (var token : new String[] {"short", "A".repeat(65), "A".repeat(42) + "!", ""}) {
            mvc.perform(post(CHECKS)
                            .with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"token\":\"" + token + "\"}"))
                    .andExpect(status().isBadRequest());
            mvc.perform(post(SETS)
                            .with(csrf())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(json(token, "a long enough password")))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(links);
    }

    @Test
    @DisplayName("S-3 a token in a query string is ignored: the body is the only place a token is read")
    void should_ignoreTokensInTheQueryString() throws Exception {
        mvc.perform(post(CHECKS + "?token=" + TOKEN)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(links);
    }

    @Test
    @DisplayName("AC-03.2 setting a password answers 204")
    void should_setAPassword() throws Exception {
        mvc.perform(post(SETS)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(TOKEN, "kiln-glaze-22xq")))
                .andExpect(status().isNoContent());

        verify(links).setPassword(TOKEN, "kiln-glaze-22xq");
    }

    @Test
    @DisplayName("AC-03.3 a common password answers 400 with code common-password on newPassword")
    void should_answer400ForACommonPassword() throws Exception {
        doThrow(new RequestValidationException("newPassword", "common-password", "That password is too common."))
                .when(links)
                .setPassword(TOKEN, "password1234567");

        mvc.perform(post(SETS)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(TOKEN, "password1234567")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("newPassword"))
                .andExpect(jsonPath("$.errors[0].code").value("common-password"));
    }

    @Test
    @DisplayName("FR-13 a used link answers 422 link-used")
    void should_answer422ForUsedLinks() throws Exception {
        doThrow(PasswordLinks.linkProblem(LinkState.USED)).when(links).setPassword(TOKEN, "kiln-glaze-22xq");

        mvc.perform(post(SETS)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json(TOKEN, "kiln-glaze-22xq")))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/link-used"));
    }

    @Test
    @DisplayName("T-2 both endpoints need a CSRF token, even for anonymous callers")
    void should_requireCsrfTokens() throws Exception {
        mvc.perform(post(CHECKS).contentType(MediaType.APPLICATION_JSON).content("{\"token\":\"" + TOKEN + "\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
        mvc.perform(post(SETS).contentType(MediaType.APPLICATION_JSON).content(json(TOKEN, "kiln-glaze-22xq")))
                .andExpect(status().isForbidden());
        verifyNoInteractions(links);
    }

    @Test
    @DisplayName("FR-13 the 422 problems for expired and superseded links carry their own slugs")
    void should_mapEveryLinkState() {
        org.assertj.core.api.Assertions.assertThat(PasswordLinks.linkProblem(LinkState.EXPIRED))
                .isInstanceOf(BusinessRuleException.class)
                .extracting(e -> e.type())
                .isEqualTo("link-expired");
        org.assertj.core.api.Assertions.assertThat(
                        PasswordLinks.linkProblem(LinkState.SUPERSEDED).type())
                .isEqualTo("link-superseded");
        org.assertj.core.api.Assertions.assertThat(
                        PasswordLinks.linkProblem(LinkState.INVALID).type())
                .isEqualTo("link-invalid");
    }

    @Test
    @DisplayName("NFR-16 the link check's answer never prints the address")
    void should_notPrintTheAddress() {
        var answer =
                new LinkCheckResponse(LinkState.VALID, LinkPurpose.CONFIRM_EMAIL, Instant.EPOCH, "eve@example.com");

        org.assertj.core.api.Assertions.assertThat(answer.toString()).doesNotContain("eve");
    }

    @Test
    @DisplayName("AC-34.2 the button's call changes the address and says so; CSRF applies; a malformed token is 400")
    void should_confirmANewAddress() throws Exception {
        var path = "/api/v1/auth/email-confirmations";
        var body = "{\"token\":\"" + TOKEN + "\"}";

        mvc.perform(post(path)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outcome").value("CONFIRMED"))
                .andExpect(jsonPath("$.purpose").value("CHANGE_EMAIL"));
        verify(emailChanges).confirm(TOKEN);
        mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mvc.perform(post(path)
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"short\"}"))
                .andExpect(status().isBadRequest());
    }
}
