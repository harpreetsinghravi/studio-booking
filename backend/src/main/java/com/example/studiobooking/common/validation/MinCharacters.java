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
 * At least {@code value} characters that can be read, counted as code points like PostgreSQL's {@code char_length}
 * ({@code @Size} would count one emoji as two). Zero-width and other invisible characters don't count, nor do spaces
 * before the first or after the last visible one, so "a" padded to three is still one character. Anything that
 * passes also passes the database's and the contract's plain length. An absent value is left to {@code @NotNull} or
 * {@code @NotBlank}.
 */
@Documented
@Constraint(validatedBy = MinCharacters.Validator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface MinCharacters {

    int value();

    String message() default "Must be at least {value} characters";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    final class Validator implements ConstraintValidator<MinCharacters, String> {

        private int min;

        @Override
        public void initialize(MinCharacters constraint) {
            min = constraint.value();
        }

        @Override
        public boolean isValid(@Nullable String value, ConstraintValidatorContext context) {
            if (value == null) {
                return true;
            }
            return readable(value) >= min;
        }

        private static int readable(String value) {
            int count = 0;
            int spaces = 0; // spaces since the last visible character: counted only if another one follows
            boolean marksCount = false; // a mark is drawn on the visible character before it
            for (int codePoint : value.codePoints().toArray()) {
                if (VisibleText.Validator.isVisible(codePoint)) {
                    count += (count == 0 ? 0 : spaces) + 1;
                    spaces = 0;
                    marksCount = true;
                } else if (Character.isSpaceChar(codePoint) || Character.isWhitespace(codePoint)) {
                    spaces++;
                    marksCount = false;
                } else if (marksCount && VisibleText.Validator.isDrawnMark(codePoint)) {
                    count++;
                }
            }
            return count;
        }
    }
}
