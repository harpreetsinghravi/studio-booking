package com.example.studiobooking.common.validation;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.jspecify.annotations.Nullable;

/**
 * The text has something to read: at least one letter, digit, punctuation mark or symbol (emoji included). Text made
 * only of spaces, zero-width characters, joiners, marks or blank "letters" looks empty on screen and in emails.
 * Empty and plain-whitespace values are left to {@code @NotBlank}, so a field gets one message.
 */
@Documented
@Constraint(validatedBy = VisibleText.Validator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface VisibleText {

    String message() default "Enter some text";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    final class Validator implements ConstraintValidator<VisibleText, String> {

        @Override
        public boolean isValid(@Nullable String value, ConstraintValidatorContext context) {
            return value == null || value.trim().isEmpty() || value.codePoints().anyMatch(Validator::isVisible);
        }

        /** A mark that changes what is on screen, unlike a variation selector or the grapheme joiner. */
        static boolean isDrawnMark(int codePoint) {
            if (codePoint == 0x034F
                    || (codePoint >= 0x180B && codePoint <= 0x180F)
                    || (codePoint >= 0xFE00 && codePoint <= 0xFE0F)
                    || (codePoint >= 0xE0100 && codePoint <= 0xE01EF)) {
                return false;
            }
            int type = Character.getType(codePoint);
            return type == Character.NON_SPACING_MARK
                    || type == Character.ENCLOSING_MARK
                    || type == Character.COMBINING_SPACING_MARK;
        }

        static boolean isVisible(int codePoint) {
            // Classed as letters or symbols by Unicode, but drawn as blank space: Hangul fillers, blank braille.
            if (codePoint == 0x115F
                    || codePoint == 0x1160
                    || codePoint == 0x3164
                    || codePoint == 0xFFA0
                    || codePoint == 0x2800) {
                return false;
            }
            return switch (Character.getType(codePoint)) {
                case Character.SPACE_SEPARATOR,
                        Character.LINE_SEPARATOR,
                        Character.PARAGRAPH_SEPARATOR,
                        Character.CONTROL,
                        Character.FORMAT,
                        Character.SURROGATE,
                        Character.UNASSIGNED,
                        Character.NON_SPACING_MARK,
                        Character.ENCLOSING_MARK,
                        Character.COMBINING_SPACING_MARK -> false;
                default -> true;
            };
        }
    }
}
