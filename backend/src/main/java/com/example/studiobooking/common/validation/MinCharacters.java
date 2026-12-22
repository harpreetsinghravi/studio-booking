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
 * At least {@code value} characters after trimming, counted as code points like PostgreSQL's {@code char_length}
 * ({@code @Size} would count one emoji as two). An absent value is left to {@code @NotNull} or {@code @NotBlank}.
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
            var stripped = value.strip();
            return stripped.codePointCount(0, stripped.length()) >= min;
        }
    }
}
