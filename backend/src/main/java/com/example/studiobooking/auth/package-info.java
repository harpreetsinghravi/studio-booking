/**
 * Sign-in, sign-out, current user, CSRF, abuse limits and the per-request session check (ADR-004 §5, ADR-007).
 * Web only: nothing here is called by other modules except the session filter wiring in {@code config}.
 */
@ApplicationModule(displayName = "auth")
@NullMarked
package com.example.studiobooking.auth;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
