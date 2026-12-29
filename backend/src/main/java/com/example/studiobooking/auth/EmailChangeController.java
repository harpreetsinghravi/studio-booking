package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.EmailChanges;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.common.web.OwnAccountHeader;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.Clock;
import java.time.Duration;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contract tag "me": a customer asks to change their address (FR-24). Here rather than in {@code accounts} for the
 * per-IP limit in front of it, as for sign-up (ADR-007): it can send email to an address the caller merely names.
 */
@RestController
@RequestMapping("/api/v1/me")
@Tag(name = "me")
class EmailChangeController {

    private final EmailChanges changes;
    private final AbuseLimiter limiter;
    private final Clock clock;

    EmailChangeController(EmailChanges changes, AbuseLimiter limiter, Clock clock) {
        this.changes = changes;
        this.limiter = limiter;
        this.clock = clock;
    }

    @PostMapping("/email-change")
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    @ResponseStatus(HttpStatus.ACCEPTED)
    void requestEmailChange(
            @Valid @RequestBody EmailChangeRequest body,
            @AuthenticationPrincipal AppUserPrincipal principal,
            HttpServletRequest request) {
        limiter.acquireIp(AbuseLimiter.IpAction.EMAIL_CHANGE, request.getRemoteAddr())
                .ifPresent(retryAt -> {
                    SecurityLog.overLimit("email-change");
                    var millis = Duration.between(clock.instant(), retryAt).toMillis();
                    throw new RateLimitedException(Math.max(1, (millis + 999) / 1000));
                });
        changes.request(principal.sessionEpoch(), body.newEmail());
    }
}
