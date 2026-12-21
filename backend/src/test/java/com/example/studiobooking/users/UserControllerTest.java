package com.example.studiobooking.users;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Web slice: status codes, validation problem shape and access per role, with the service mocked. */
@WebMvcTest(UserController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class UserControllerTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    UserService userService;

    @Test
    void anonymousCallersGet401Problem() throws Exception {
        mvc.perform(get("/api/v1/users"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("Content-Type", MediaType.APPLICATION_PROBLEM_JSON_VALUE))
                .andExpect(jsonPath("$.type").value("https://example.com/problems/unauthenticated"))
                .andExpect(jsonPath("$.correlationId").isNotEmpty());
    }

    @Test
    void nonAdminsGet403Problem() throws Exception {
        mvc.perform(get("/api/v1/users").with(TestPrincipals.user()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/forbidden"));
        verifyNoInteractions(userService);
    }

    @Test
    void adminsCanList() throws Exception {
        when(userService.list(anyInt(), anyInt(), any(), any(), any(), any()))
                .thenReturn(new PageResponse<>(List.of(), new PageResponse.PageMetadata(0, 20, 0, 0)));

        mvc.perform(get("/api/v1/users").with(TestPrincipals.admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page.size").value(20));
    }

    @Test
    void invalidQueryParametersAreFieldErrors() throws Exception {
        mvc.perform(get("/api/v1/users?size=101&sort=password,asc").with(TestPrincipals.admin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("size"));
        mvc.perform(get("/api/v1/users?sort=password,asc").with(TestPrincipals.admin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("sort"));
        mvc.perform(get("/api/v1/users?status=GONE").with(TestPrincipals.admin()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("status"));
    }

    @Test
    void createValidatesTheBodyAndListsEveryFieldError() throws Exception {
        mvc.perform(
                        post("/api/v1/users")
                                .with(TestPrincipals.admin())
                                .with(csrf())
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"email\":\"not-an-email\",\"displayName\":\"\",\"roles\":[],\"initialPassword\":\"short\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/validation"))
                .andExpect(jsonPath("$.errors[?(@.field=='email')].message")
                        .value("Enter an email address in the correct format, like name@example.com"))
                .andExpect(jsonPath("$.errors[?(@.field=='displayName')]").exists())
                .andExpect(jsonPath("$.errors[?(@.field=='roles')].message").value("Select at least one role"))
                .andExpect(jsonPath("$.errors[?(@.field=='initialPassword')]").exists());
        verifyNoInteractions(userService);
    }

    @Test
    void unknownPropertiesAreRejected() throws Exception {
        mvc.perform(post("/api/v1/users")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"a@example.com\",\"displayName\":\"A\",\"roles\":[\"USER\"],"
                                + "\"initialPassword\":\"a long passphrase\",\"isAdmin\":true}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/bad-request"));
    }

    @Test
    void mutationsWithoutCsrfAreRejected() throws Exception {
        mvc.perform(post("/api/v1/users")
                        .with(TestPrincipals.admin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/csrf-token"));
    }
}
