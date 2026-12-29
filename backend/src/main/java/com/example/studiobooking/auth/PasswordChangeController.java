package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.PasswordChanges;
import com.example.studiobooking.common.security.AppUserPrincipal;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contract tag "auth": a signed-in user changes their password (FR-25). Every other session of the account ends at its
 * next request; this one goes on under the new epoch and a new session id, so that a copy of the old cookie ends too.
 * The CSRF token stays: it is the same user.
 */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "auth")
class PasswordChangeController {

    private final PasswordChanges changes;
    private final ReenteredPassword current;
    private final SecurityContextRepository contexts;

    PasswordChangeController(PasswordChanges changes, ReenteredPassword current, SecurityContextRepository contexts) {
        this.changes = changes;
        this.current = current;
        this.contexts = contexts;
    }

    @PostMapping("/password-change")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(
            @Valid @RequestBody ChangePasswordRequest body,
            @AuthenticationPrincipal AppUserPrincipal principal,
            HttpServletRequest request,
            HttpServletResponse response) {
        changes.requireAcceptable(body.newPassword());
        current.requireCurrent(principal.id(), body.currentPassword(), request.getRemoteAddr());
        var epoch = changes.change(principal.sessionEpoch(), body.newPassword());
        keepSignedIn(principal, epoch, request, response);
    }

    /** Package-private for tests. */
    void keepSignedIn(AppUserPrincipal principal, int epoch, HttpServletRequest request, HttpServletResponse response) {
        var renewed = new AppUserPrincipal(principal.id(), principal.roles(), epoch, principal.authenticatedAt());
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(renewed, null, renewed.authorities()));
        SecurityContextHolder.setContext(context);
        try {
            store(context, request, response);
        } catch (IllegalStateException endedMeanwhile) {
            // Another request of this session met the new epoch and ended it between two of these calls. The password
            // is changed: the answer says so, with a new session.
            store(context, request, response);
        }
    }

    private void store(SecurityContext context, HttpServletRequest request, HttpServletResponse response) {
        if (request.getSession(false) == null) {
            request.getSession(true);
        } else {
            request.changeSessionId();
        }
        contexts.saveContext(context, request, response);
    }
}
