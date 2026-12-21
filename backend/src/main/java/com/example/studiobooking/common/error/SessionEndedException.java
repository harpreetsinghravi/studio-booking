package com.example.studiobooking.common.error;

import org.springframework.security.core.AuthenticationException;

/** 401 {@code session-ended}: the session was valid once but its account changed or the 12 h limit passed. */
public class SessionEndedException extends AuthenticationException {

    public SessionEndedException() {
        super("Session ended");
    }
}
