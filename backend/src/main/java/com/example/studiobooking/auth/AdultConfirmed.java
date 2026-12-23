package com.example.studiobooking.auth;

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

/** The "I am 18 or older" confirmation: present and true (FR-10, AC-15.2). */
@Documented
@Constraint(validatedBy = AdultConfirmed.Validator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@interface AdultConfirmed {

    String message() default "You must be 18 or older to book classes";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    final class Validator implements ConstraintValidator<AdultConfirmed, Boolean> {

        @Override
        public boolean isValid(@Nullable Boolean value, ConstraintValidatorContext context) {
            return Boolean.TRUE.equals(value);
        }
    }
}
