package com.example.studiobooking.common.error;

import org.springframework.http.HttpStatus;

/** 409: the request conflicts with current state (e.g. a duplicate unique value). */
public class ConflictException extends ProblemException {

    public ConflictException(String type, String detail) {
        super(HttpStatus.CONFLICT, type, detail);
    }
}
