package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.NewPassword;
import com.example.studiobooking.common.validation.MaxCharacters;
import com.example.studiobooking.common.validation.NewEmail;
import com.example.studiobooking.common.validation.VisibleText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema SignUpRequest. There is no role, status or id: any other property is refused (threat T-3). Spring
 * can log request objects at DEBUG, so none of the values is printed (NFR-16).
 */
record SignUpRequest(
        @NotBlank(message = "Enter your name")
        @VisibleText(message = "Enter your name")
        @MaxCharacters(value = 100, message = "Name must be 100 characters or fewer")
        // Controls, lone surrogates, line separators and the bidi characters that reorder the text around them.
        @Pattern(
                regexp = "^[^\\p{Cc}\\p{Cs}\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]*$",
                message = "Name can’t contain control characters")
        @Schema(maxLength = 100)
        String name,

        @NotBlank(message = "Enter an email address like name@example.com")
        @Size(max = 254, message = "Email address must be 254 characters or fewer")
        @NewEmail
        @Schema(format = "email", maxLength = 254, pattern = NewEmail.PATTERN)
        String email,

        @NotNull(message = "Enter a password") @NewPassword @Schema(minLength = 15, maxLength = 64)
        String password,

        @Pattern(regexp = SignUpRequest.PHONE, message = "Enter a phone number, for example 555-0142") @Nullable
        String phone,

        @AdultConfirmed @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Boolean adultConfirmed) {

    static final String PHONE = "^[0-9 +()-]{7,20}$";

    @Override
    public String toString() {
        return "SignUpRequest[***]";
    }
}
