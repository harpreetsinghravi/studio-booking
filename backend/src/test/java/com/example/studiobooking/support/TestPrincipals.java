package com.example.studiobooking.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;

import com.example.studiobooking.common.security.AppUserPrincipal;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Signs a MockMvc request in as the real principal type (@WithMockUser would give the wrong type). */
public final class TestPrincipals {

    private TestPrincipals() {}

    public static RequestPostProcessor as(UUID id, String... roles) {
        var principal = new AppUserPrincipal(id, "user-" + id + "@example.com", "Test user", Set.of(roles));
        return authentication(
                UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
    }

    public static RequestPostProcessor admin() {
        return as(UUID.randomUUID(), "ADMIN", "USER");
    }

    public static RequestPostProcessor user() {
        return as(UUID.randomUUID(), "USER");
    }
}
