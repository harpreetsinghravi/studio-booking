package com.example.studiobooking.privacy;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.CustomerAccounts;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Web slice of the download and closure endpoints: access per role, CSRF, the account header and the headers. */
@WebMvcTest(MyDataController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class, MyDataControllerTest.Zone.class})
class MyDataControllerTest {

    private static final UUID ANA = UUID.fromString("0192f0a0-0000-7000-8000-000000000001");
    private static final String EXPORT = "/api/v1/me/data-export";

    @TestConfiguration(proxyBeanMethods = false)
    static class Zone {
        @Bean
        StudioTime studioTime() {
            return new StudioTime(ZoneId.of("America/New_York"));
        }
    }

    @Autowired
    MockMvc mvc;

    @MockitoBean
    OwnData data;

    private static MockHttpServletRequestBuilder close(String body) {
        return post("/api/v1/me/closure")
                .header("X-Account-Id", ANA)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    @Test
    @DisplayName("The file is dated by the studio's clock, not UTC, and never cached")
    void should_download() throws Exception {
        var at = Instant.parse("2027-01-05T03:00:00Z");
        when(data.export())
                .thenReturn(new MyDataExport(
                        at,
                        new CustomerAccounts.Details(
                                ANA, "Ana", "ana@example.com", null, AccountStatus.ACTIVE, at, at, at, at, null),
                        List.of(),
                        List.of(),
                        List.of()));

        mvc.perform(get(EXPORT).with(TestPrincipals.as(ANA, Role.CUSTOMER)))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string(
                                "Content-Disposition",
                                "attachment; filename=\"studio-booking-my-data-2027-01-04.json\""));
    }

    @Test
    @DisplayName("204 clears the session and CSRF cookies")
    void should_close() throws Exception {
        mvc.perform(close("{\"password\":\"x\"}")
                        .with(TestPrincipals.as(ANA, Role.CUSTOMER))
                        .with(csrf()))
                .andExpect(status().isNoContent())
                .andExpect(cookie().maxAge("SESSION", 0));
    }

    @Test
    @DisplayName("Visitors 401, no CSRF 403, no header 400, no password 400")
    void should_refuse() throws Exception {
        var ana = TestPrincipals.as(ANA, Role.CUSTOMER);
        mvc.perform(get(EXPORT)).andExpect(status().isUnauthorized());
        mvc.perform(close("{\"password\":\"x\"}").with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(close("{\"password\":\"x\"}").with(ana)).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/me/closure")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"x\"}")
                        .with(ana)
                        .with(csrf()))
                .andExpect(status().isBadRequest());
        mvc.perform(close("{}").with(ana).with(csrf())).andExpect(status().isBadRequest());
        verifyNoInteractions(data);
    }

    @ParameterizedTest
    @EnumSource(names = {"TEACHER", "ADMIN"})
    void should_refuseStaff(Role role) throws Exception {
        var staff = TestPrincipals.as(UUID.randomUUID(), role);
        mvc.perform(get(EXPORT).with(staff)).andExpect(status().isForbidden());
        mvc.perform(close("{\"password\":\"x\"}").with(staff).with(csrf())).andExpect(status().isForbidden());
        verifyNoInteractions(data);
    }
}
