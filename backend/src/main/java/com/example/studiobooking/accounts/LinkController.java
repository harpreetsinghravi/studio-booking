package com.example.studiobooking.accounts;

import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "auth": the public endpoints behind emailed links. The token is the only credential. */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "auth")
class LinkController {

    private final PasswordLinks links;

    private final EmailChanges emailChanges;

    LinkController(PasswordLinks links, EmailChanges emailChanges) {
        this.links = links;
        this.emailChanges = emailChanges;
    }

    @PostMapping("/link-checks")
    LinkCheckResponse checkLink(@Valid @RequestBody TokenRequest request) {
        return links.check(request.token());
    }

    /** Only the page's button calls this: loading the page changes nothing (mail scanners open links). */
    @PostMapping("/email-confirmations")
    EmailConfirmationResponse confirmEmail(@Valid @RequestBody TokenRequest request) {
        emailChanges.confirm(request.token());
        return EmailConfirmationResponse.changed();
    }

    @PostMapping("/password-sets")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void setPasswordWithLink(@Valid @RequestBody SetPasswordRequest request) {
        links.setPassword(request.token(), request.newPassword());
    }
}
