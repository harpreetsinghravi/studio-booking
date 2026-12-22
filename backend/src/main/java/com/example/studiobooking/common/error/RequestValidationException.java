package com.example.studiobooking.common.error;

import java.util.List;
import org.springframework.http.HttpStatus;

/** 400 with field errors, for checks Bean Validation can't express (e.g. password policy, sort allow-list). */
public class RequestValidationException extends ProblemException {

    private final List<FieldErrorItem> errors;

    public RequestValidationException(String field, String code, String message) {
        super(HttpStatus.BAD_REQUEST, "validation", "Check the highlighted fields.");
        this.errors = List.of(new FieldErrorItem(field, message, code));
    }

    public RequestValidationException(List<FieldErrorItem> errors) {
        super(HttpStatus.BAD_REQUEST, "validation", "Check the highlighted fields.");
        this.errors = List.copyOf(errors);
    }

    public List<FieldErrorItem> errors() {
        return errors;
    }
}
