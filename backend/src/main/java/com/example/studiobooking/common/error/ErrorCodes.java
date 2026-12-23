package com.example.studiobooking.common.error;

import jakarta.validation.ConstraintViolation;
import java.util.Collection;
import org.hibernate.validator.engine.HibernateConstraintViolation;
import org.springframework.context.MessageSourceResolvable;
import org.springframework.validation.ObjectError;

/**
 * Maps Bean Validation constraints to the stable field-error codes of the contract (FieldError.code:
 * required, min-length, max-length, pattern, range, email), so clients never depend on Spring's code names.
 */
final class ErrorCodes {

    private ErrorCodes() {}

    static String of(MessageSourceResolvable error) {
        var codes = error.getCodes();
        if (codes == null || codes.length == 0) {
            return "invalid";
        }
        var last = codes[codes.length - 1];
        var constraint = last.contains(".") ? last.substring(last.lastIndexOf('.') + 1) : last;
        return switch (constraint) {
            case "NotBlank", "NotNull", "NotEmpty", "VisibleText" -> "required";
            case "MaxCharacters" -> "max-length";
            case "MinCharacters" -> "min-length";
            case "MultipleOf" -> "step";
            case "Email", "NewEmail" -> "email";
            case "Pattern" -> "pattern";
            case "Min", "Max", "Positive", "PositiveOrZero", "DecimalMin", "DecimalMax" -> "range";
            case "Size" -> sizeCode(error);
            case "AdultConfirmed" -> "adult-required";
            // A constraint with several rules says which one was broken (accounts.NewPassword).
            case "NewPassword" -> payloadCode(error);
            case "TypeMismatch" -> "type-mismatch";
            default -> "invalid";
        };
    }

    private static String payloadCode(MessageSourceResolvable error) {
        if (error instanceof ObjectError objectError && objectError.contains(ConstraintViolation.class)) {
            ConstraintViolation<?> violation = objectError.unwrap(ConstraintViolation.class);
            HibernateConstraintViolation<?> detailed = violation.unwrap(HibernateConstraintViolation.class);
            Object code = detailed.getDynamicPayload(Object.class);
            if (code != null) {
                return code.toString();
            }
        }
        return "invalid";
    }

    private static String sizeCode(MessageSourceResolvable error) {
        if (error instanceof ObjectError objectError && objectError.contains(ConstraintViolation.class)) {
            var violation = objectError.unwrap(ConstraintViolation.class);
            var min = violation.getConstraintDescriptor().getAttributes().get("min");
            var value = violation.getInvalidValue();
            int length = switch (value) {
                case CharSequence text -> (int) text.codePoints().count();
                case Collection<?> collection -> collection.size();
                case null, default -> 0;
            };
            if (min instanceof Integer minimum && length < minimum) {
                return "min-length";
            }
        }
        return "max-length";
    }
}
