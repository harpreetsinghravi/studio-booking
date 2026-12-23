package com.example.studiobooking.classes;

import com.example.studiobooking.common.validation.MaxCharacters;
import com.example.studiobooking.common.validation.MinCharacters;
import com.example.studiobooking.common.validation.MultipleOf;
import com.example.studiobooking.common.validation.UnicodeSpaces;
import com.example.studiobooking.common.validation.VisibleText;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema ClassInput (field rules in 02-requirements.md). Title and description are trimmed before they are
 * checked and stored, and browser line breaks become {@code \n}, so lengths count the same everywhere. Whether the
 * start exists, is in the future and the teacher is Active is checked by the service.
 */
record ClassInput(
        @NotBlank(message = ClassInput.TITLE_RULE)
        @VisibleText(message = ClassInput.TITLE_RULE)
        @MinCharacters(value = 3, message = ClassInput.TITLE_RULE)
        @MaxCharacters(value = 80, message = ClassInput.TITLE_RULE)
        // No controls (NUL would fail in the database), line breaks, unpaired surrogates or text-reordering marks.
        @Pattern(
                regexp = "^[^\\p{Cc}\\p{Cs}\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069]*$",
                message = "Title can’t contain control characters")
        @Schema(minLength = 3, maxLength = 80)
        String title,

        @NotBlank(message = ClassInput.DESCRIPTION_RULE)
        @VisibleText(message = ClassInput.DESCRIPTION_RULE)
        @MinCharacters(value = 10, message = ClassInput.DESCRIPTION_RULE)
        @MaxCharacters(value = 1000, message = ClassInput.DESCRIPTION_RULE)
        // The controls listed by range so that tab and line feed stay. One character class, not an alternation inside
        // a repetition: that recurses once per character and overflows the stack on a very long text.
        @Pattern(
                regexp = "^[^\\x00-\\x08\\x0B-\\x1F\\x7F-\\x9F\\p{Cs}\\u202A-\\u202E\\u2066-\\u2069]*$",
                message = "Description can’t contain control characters")
        @Schema(minLength = 10, maxLength = 1000)
        String description,

        @NotBlank(message = ClassInput.START_REQUIRED) String startLocal,

        @NotNull(message = ClassInput.DURATION_RULE)
        @Min(value = 30, message = ClassInput.DURATION_RULE)
        @Max(value = 480, message = ClassInput.DURATION_RULE)
        @MultipleOf(value = 15, message = "Length must be in 15-minute steps")
        Integer durationMinutes,

        @NotNull(message = "Choose a teacher") UUID teacherId,

        @NotNull(message = ClassInput.CAPACITY_RULE)
        @Min(value = 1, message = ClassInput.CAPACITY_RULE)
        @Max(value = 30, message = ClassInput.CAPACITY_RULE)
        Integer capacity,

        @Pattern(regexp = "^[0-9]{1,3}\\.[0-9]{2}$", message = "Enter a price like 45 or 45.50") @Nullable
        String priceUsd) {

    static final String TITLE_RULE = "Title must be 3 to 80 characters";
    static final String DESCRIPTION_RULE = "Description must be 10 to 1,000 characters";
    static final String START_REQUIRED = "Enter a start date and time";
    static final String DURATION_RULE = "Length must be between 30 minutes and 8 hours";
    static final String CAPACITY_RULE = "Capacity must be 1 to 30";

    ClassInput {
        title = tidy(title);
        description = tidy(description);
    }

    private static String tidy(String text) {
        // Null arrives here from a request without the property; @NotBlank reports it.
        return text == null ? null : UnicodeSpaces.trim(text.replace("\r\n", "\n"));
    }

    @Override
    public String toString() {
        return "ClassInput[teacherId=" + teacherId + ", startLocal=" + startLocal + "]";
    }
}
