package com.example.studiobooking.common.security;

import java.util.UUID;
import org.springframework.security.core.context.SecurityContextHolder;

/** Who is acting now, for audit columns (NFR-14): the signed-in account, else the system (the nil UUID). */
public final class CurrentActor {

    /** Start-up work, jobs and link holders with no session. */
    public static final UUID SYSTEM = new UUID(0L, 0L);

    private CurrentActor() {}

    public static UUID id() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof AppUserPrincipal principal) {
            return principal.id();
        }
        return SYSTEM;
    }
}
