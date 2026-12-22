package com.example.studiobooking.common.error;

/** One entry of {@code ProblemDetail.errors} (contract schema FieldError). */
public record FieldErrorItem(String field, String message, String code) {}
