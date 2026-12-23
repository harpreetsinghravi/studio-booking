package com.example.studiobooking.common.error;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;
import org.springframework.validation.Errors;

/**
 * Bean Validation results as contract field errors, for a controller that hands them to its service so they can be
 * answered together with the checks only the service can make (FR-55: a message next to each failing field).
 */
public final class FieldErrors {

    private static final List<String> MOST_USEFUL_FIRST = List.of("required", "min-length", "max-length", "range");

    private FieldErrors() {}

    /** One error per field, so a field that breaks two constraints gets one message. */
    public static List<FieldErrorItem> of(Errors errors) {
        var byField = new LinkedHashMap<String, FieldErrorItem>();
        errors.getFieldErrors().stream()
                .map(error -> new FieldErrorItem(
                        error.getField(),
                        Objects.requireNonNullElse(error.getDefaultMessage(), "Enter a valid value."),
                        ErrorCodes.of(error)))
                .sorted(Comparator.comparingInt(FieldErrors::rank))
                .forEach(item -> byField.putIfAbsent(item.field(), item));
        return new ArrayList<>(byField.values());
    }

    private static int rank(FieldErrorItem item) {
        var index = MOST_USEFUL_FIRST.indexOf(item.code());
        return index < 0 ? MOST_USEFUL_FIRST.size() : index;
    }
}
