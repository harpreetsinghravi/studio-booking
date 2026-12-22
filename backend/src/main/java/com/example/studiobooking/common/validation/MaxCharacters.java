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
 * At most {@code value} characters after trimming, counted as Unicode code points: the way the contract's
 * {@code maxLength} and PostgreSQL's {@code char_length} count. {@code @Size} counts UTF-16 units, so an emoji
 * would count twice.
 */
@Documented
@Constraint(validatedBy = MaxCharacters.Validator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface MaxCharacters {

    int value();

    String message() default "Must be {value} characters or fewer";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    final class Validator implements ConstraintValidator<MaxCharacters, String> {

        private int max;

        @Override
        public void initialize(MaxCharacters constraint) {
            max = constraint.value();
        }

        @Override
        public boolean isValid(@Nullable String value, ConstraintValidatorContext context) {
            if (value == null) {
                return true;
            }
            var stripped = value.strip();
            return stripped.codePointCount(0, stripped.length()) <= max;
        }
    }
}
