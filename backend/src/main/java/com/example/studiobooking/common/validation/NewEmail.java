package com.example.studiobooking.common.validation;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import jakarta.validation.ReportAsSingleViolation;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Pattern;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * An address that may be <b>stored</b> (contract schema NewEmail, CR-1): valid syntax, a domain with a dot and at
 * least 2 characters after the last one, and ASCII only. An internationalised domain is accepted in its {@code xn--}
 * form and never converted. Not for addresses that are only looked up (sign-in, password reset): those already
 * stored keep working. An empty value is left to {@code @NotBlank}, so a field gets one message.
 *
 * <p>The length is checked before the pattern: Java's regex engine recurses once per domain label, so an address of
 * several thousand labels would overflow the stack ({@code @Size} doesn't stop the other constraints from running).
 */
@Documented
@Email
@Pattern(regexp = "(?=.{0,254}\\z)(?:" + NewEmail.PATTERN + ")?")
@ReportAsSingleViolation
@Constraint(validatedBy = {})
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface NewEmail {

    /** The contract's pattern, character for character: printable ASCII before the @, then the dotted domain. */
    String PATTERN = "^[!-?A-~]+@([A-Za-z0-9-]+\\.)+[A-Za-z0-9-]{2,}$";

    String message() default "Enter an email address like name@example.com";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
