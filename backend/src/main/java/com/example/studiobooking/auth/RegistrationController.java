package com.example.studiobooking.auth;

import com.example.studiobooking.common.security.AppUserPrincipal;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.net.URI;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contract tag "auth": customer sign-up and a new confirmation link. Who may call them is decided in SecurityConfig:
 * sign-up only without a session, resend without one or as a customer.
 */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "auth")
class RegistrationController {

    /** Where the new customer's own profile is (contract: Location). */
    private static final URI PROFILE = URI.create("/api/v1/me/profile");

    private final CustomerRegistration registration;

    RegistrationController(CustomerRegistration registration) {
        this.registration = registration;
    }

    @PostMapping("/sign-up")
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<SignUpResponse> signUp(@Valid @RequestBody SignUpRequest request, HttpServletRequest httpRequest) {
        var created = registration.signUp(request, httpRequest.getRemoteAddr());
        return ResponseEntity.created(PROFILE).body(created);
    }

    @PostMapping("/email-confirmations/resend")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void resendEmailConfirmation(
            @Valid @RequestBody(required = false) @Nullable ResendConfirmationRequest request,
            @Parameter(hidden = true) @AuthenticationPrincipal @Nullable AppUserPrincipal principal,
            HttpServletRequest httpRequest) {
        registration.resend(
                request == null ? null : request.token(),
                principal == null ? null : principal.id(),
                httpRequest.getRemoteAddr());
    }
}
