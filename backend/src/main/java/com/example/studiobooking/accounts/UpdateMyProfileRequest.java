package com.example.studiobooking.accounts;

import com.example.studiobooking.common.validation.ComposedText;
import com.example.studiobooking.common.validation.MaxCharacters;
import com.example.studiobooking.common.validation.VisibleText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema UpdateMyProfileRequest: the rules of sign-up for the same two fields. There is no id, email or
 * status: any other property is refused (threat T-3). Spring can log request objects, so nothing is printed (NFR-16).
 */
record UpdateMyProfileRequest(
        @NotBlank(message = "Enter your name")
        @VisibleText(message = "Enter your name")
        @MaxCharacters(value = 100, message = "Name must be 100 characters or fewer")
        @Pattern(
                regexp = "^[^\\p{Cc}\\p{Cs}\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]*$",
                message = "Name can’t contain control characters")
        @Schema(maxLength = 100)
        String name,

        @Pattern(regexp = "^[0-9 +()-]{7,20}$", message = "Enter a phone number, for example 555-0142") @Nullable
        String phone) {

    // Before validation, so that the length is counted on what is stored.
    UpdateMyProfileRequest {
        name = ComposedText.of(name);
    }

    @Override
    public String toString() {
        return "UpdateMyProfileRequest[***]";
    }
}
