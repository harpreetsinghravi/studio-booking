package com.example.studiobooking.common.security;

/**
 * Request attribute set by the session filter when the caller's session no longer matches its account (gone,
 * deactivated, epoch changed, 12 h limit). The authentication entry point then answers 401 {@code session-ended}
 * instead of {@code unauthenticated}; public endpoints just see an anonymous caller.
 */
public final class SessionEnded {

    public static final String REQUEST_ATTRIBUTE = SessionEnded.class.getName() + ".ENDED";

    private SessionEnded() {}
}
