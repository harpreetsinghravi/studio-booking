package com.example.studiobooking.users;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestPrincipals;
import jakarta.persistence.EntityManagerFactory;
import java.util.Set;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

/** Users API end to end: security, validation, transactions, ETags and SQL statement counts on PostgreSQL. */
@IntegrationTest
@Import(TestUsers.class)
class UserApiIT {

    @Autowired
    MockMvc mvc;

    @Autowired
    TestUsers testUsers;

    @Autowired
    JsonMapper json;

    @Autowired
    EntityManagerFactory entityManagerFactory;

    @Test
    void createThenGetReturnsTheUserWithLocationAndETag() throws Exception {
        var email = TestUsers.uniqueEmail("grace");
        var created = mvc.perform(post("/api/v1/users")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody(email.toUpperCase(), "Grace Hopper", "a long passphrase", "USER", "ADMIN")))
                .andExpect(status().isCreated())
                .andExpect(header().string("ETag", "\"0\""))
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.roles[0]").value("ADMIN"))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.version").value(0))
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();
        var location = created.getResponse().getHeader("Location");
        assertThat(location).matches(".*/api/v1/users/[0-9a-f-]{36}");

        mvc.perform(get(location).with(TestPrincipals.admin()))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"0\""))
                .andExpect(jsonPath("$.displayName").value("Grace Hopper"));
    }

    @Test
    void duplicateEmailIsAConflictIgnoringCase() throws Exception {
        var email = TestUsers.uniqueEmail("dup");
        testUsers.create(email, "First", "a long passphrase", Set.of(Role.USER));

        mvc.perform(post("/api/v1/users")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody(email.toUpperCase(), "Second", "a long passphrase", "USER")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/duplicate-email"))
                .andExpect(jsonPath("$.detail").value("A user with this email address already exists"));
    }

    @Test
    void commonPasswordsAreRejectedOnTheField() throws Exception {
        mvc.perform(post("/api/v1/users")
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(createBody(TestUsers.uniqueEmail("weak"), "Weak", "123456789012", "USER")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("initialPassword"))
                .andExpect(jsonPath("$.errors[0].code").value("CommonPassword"));
    }

    @Test
    void updateUsesOptimisticLockingThroughIfMatch() throws Exception {
        var id = testUsers.create(TestUsers.uniqueEmail("edit"), "Before", "a long passphrase", Set.of(Role.USER));
        var body = "{\"displayName\":\"After\",\"roles\":[\"USER\"],\"status\":\"ACTIVE\"}";

        mvc.perform(put("/api/v1/users/{id}", id)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isPreconditionRequired())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/if-match-required"));

        mvc.perform(put("/api/v1/users/{id}", id)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .header("If-Match", "\"0\"")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", "\"1\""))
                .andExpect(jsonPath("$.displayName").value("After"));

        mvc.perform(put("/api/v1/users/{id}", id)
                        .with(TestPrincipals.admin())
                        .with(csrf())
                        .header("If-Match", "\"0\"")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isPreconditionFailed())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/stale-version"));
    }

    @Test
    void adminsCantDemoteThemselves() throws Exception {
        var id = testUsers.create(
                TestUsers.uniqueEmail("self"), "Self", "a long passphrase", Set.of(Role.ADMIN, Role.USER));

        mvc.perform(put("/api/v1/users/{id}", id)
                        .with(TestPrincipals.as(id, "ADMIN", "USER"))
                        .with(csrf())
                        .header("If-Match", "\"0\"")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"displayName\":\"Self\",\"roles\":[\"USER\"],\"status\":\"ACTIVE\"}"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/self-lockout"));
    }

    @Test
    void unknownUserIsNotFound() throws Exception {
        mvc.perform(get("/api/v1/users/{id}", UUID.randomUUID()).with(TestPrincipals.admin()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.type").value("https://example.com/problems/not-found"));
    }

    @Test
    void listFiltersSortsAndPagesWithoutNPlusOneQueries() throws Exception {
        var tag = "zq" + UUID.randomUUID().toString().substring(0, 6);
        for (var name : new String[] {"Delta", "Alpha", "Charlie", "Bravo", "Echo"}) {
            testUsers.create(
                    tag + "-" + name.toLowerCase() + "@example.com",
                    name + " " + tag,
                    "a long passphrase",
                    Set.of(Role.USER));
        }
        var admin = testUsers.create(
                tag + "-admin@example.com", "Zulu " + tag, "a long passphrase", Set.of(Role.ADMIN, Role.USER));
        testUsers.setStatus(admin, UserStatus.DISABLED);

        var statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        mvc.perform(get("/api/v1/users")
                        .param("q", tag.toUpperCase())
                        .param("size", "4")
                        .with(TestPrincipals.admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(4))
                .andExpect(jsonPath("$.content[0].displayName").value("Alpha " + tag))
                .andExpect(jsonPath("$.content[3].displayName").value("Delta " + tag))
                .andExpect(jsonPath("$.content[0].roles[0]").value("USER"))
                .andExpect(jsonPath("$.page.totalElements").value(6))
                .andExpect(jsonPath("$.page.totalPages").value(2));
        // count + page + one batched roles query
        assertThat(statistics.getPrepareStatementCount()).isLessThanOrEqualTo(3);

        mvc.perform(get("/api/v1/users")
                        .param("q", tag)
                        .param("role", "ADMIN")
                        .param("status", "DISABLED")
                        .with(TestPrincipals.admin()))
                .andExpect(jsonPath("$.page.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].displayName").value("Zulu " + tag));

        mvc.perform(get("/api/v1/users")
                        .param("q", tag)
                        .param("sort", "displayName,desc")
                        .with(TestPrincipals.admin()))
                .andExpect(jsonPath("$.content[0].displayName").value("Zulu " + tag));
    }

    @Test
    void searchTreatsWildcardsLiterally() throws Exception {
        mvc.perform(get("/api/v1/users").param("q", "%_%").with(TestPrincipals.admin()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page.totalElements").value(0));
    }

    private String createBody(String email, String displayName, String password, String... roles) {
        return json.writeValueAsString(new java.util.LinkedHashMap<String, Object>() {
            {
                put("email", email);
                put("displayName", displayName);
                put("roles", roles);
                put("initialPassword", password);
            }
        });
    }
}
