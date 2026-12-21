package com.example.studiobooking.common.security;

import java.io.Serializable;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.core.AuthenticatedPrincipal;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/**
 * The signed-in account as stored in the HTTP session (ADR-004): its id, the authority names derived from its role
 * (for example ADMIN and STAFF, authorities ROLE_ADMIN and ROLE_STAFF), the session epoch it signed in under and
 * when. It holds no name or email, so it can't leak personal data into logs. The authorities are rebuilt from the
 * account on every request by the session filter, so a role change applies from the next request (FR-79).
 */
public record AppUserPrincipal(UUID id, Set<String> roles, int sessionEpoch, Instant authenticatedAt)
        implements AuthenticatedPrincipal, Serializable {

    public AppUserPrincipal {
        roles = Set.copyOf(roles);
    }

    @Override
    public String getName() {
        return id.toString();
    }

    public List<GrantedAuthority> authorities() {
        return roles.stream()
                .sorted()
                .<GrantedAuthority>map(role -> new SimpleGrantedAuthority("ROLE_" + role))
                .toList();
    }
}
