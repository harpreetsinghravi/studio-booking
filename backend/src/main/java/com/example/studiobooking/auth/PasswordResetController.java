package com.example.studiobooking.auth;

import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "auth": the request for a reset link. Always 202 with an empty body (FR-20). */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "auth")
class PasswordResetController {

    private final PasswordResetRequests requests;

    PasswordResetController(PasswordResetRequests requests) {
        this.requests = requests;
    }

    @PostMapping("/password-resets")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void requestPasswordReset(@Valid @RequestBody PasswordResetRequest request) {
        requests.accept(request.email());
    }
}
