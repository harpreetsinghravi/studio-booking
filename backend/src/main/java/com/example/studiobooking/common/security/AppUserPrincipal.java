package com.example.studiobooking.common.security;

import java.io.Serializable;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.core.AuthenticatedPrincipal;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/** The signed-in user as stored in the HTTP session. Roles are names such as ADMIN (authority ROLE_ADMIN). */
public record AppUserPrincipal(UUID id, String email, String displayName, Set<String> roles)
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
