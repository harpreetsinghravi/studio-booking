package com.example.studiobooking.common.error;

import org.springframework.http.HttpStatus;

/** 404. Also used for resources the caller may not see, so their existence is not revealed. */
public class NotFoundException extends ProblemException {

    public NotFoundException(String detail) {
        super(HttpStatus.NOT_FOUND, "not-found", detail);
    }
}
