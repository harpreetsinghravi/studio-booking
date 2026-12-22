package com.example.studiobooking.common.error;

import org.springframework.http.HttpStatus;

/** 422: the request is well-formed but violates a business rule. */
public class BusinessRuleException extends ProblemException {

    public BusinessRuleException(String type, String detail) {
        super(HttpStatus.UNPROCESSABLE_CONTENT, type, detail);
    }
}
