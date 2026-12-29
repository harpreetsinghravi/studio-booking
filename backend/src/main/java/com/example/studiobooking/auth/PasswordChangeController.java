package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.PasswordChanges;
import com.example.studiobooking.common.security.AppUserPrincipal;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contract tag "auth": a signed-in user changes their password (FR-25). Every other session of the account ends at its
 * next request; this one goes on under the new epoch and a new session id, so that a copy of the old cookie ends too.
 * The CSRF token stays: it is the same user. A session that has ended while the change ran (sign-out in another tab)
 * stays ended: the password is changed, and nobody is signed in again.
 */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "auth")
class PasswordChangeController {

    private final PasswordChanges changes;
    private final ReenteredPassword current;

    PasswordChangeController(PasswordChanges changes, ReenteredPassword current) {
        this.changes = changes;
        this.current = current;
    }

    @PostMapping("/password-change")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(
            @Valid @RequestBody ChangePasswordRequest body,
            @AuthenticationPrincipal AppUserPrincipal principal,
            HttpServletRequest request) {
        changes.requireAcceptable(body.newPassword());
        current.requireCurrent(principal.id(), body.currentPassword(), request.getRemoteAddr());
        var epoch = changes.change(principal.sessionEpoch(), body.newPassword());
        keepSignedIn(principal, epoch, request);
    }

    /**
     * Writes into the session that is there, and never makes one: not by {@code getSession(true)}, and not by the
     * context repository, which creates a session when it finds none. Package-private for tests.
     */
    void keepSignedIn(AppUserPrincipal principal, int epoch, HttpServletRequest request) {
        var renewed = new AppUserPrincipal(principal.id(), principal.roles(), epoch, principal.authenticatedAt());
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(renewed, null, renewed.authorities()));
        SecurityContextHolder.setContext(context);
        var session = request.getSession(false);
        if (session == null) {
            return;
        }
        try {
            // In this order: a request that comes with the old id before the change of id finds the new epoch there.
            session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);
            request.changeSessionId();
        } catch (IllegalStateException endedMeanwhile) {
            // Ended between these calls. It stays ended.
        }
    }
}
