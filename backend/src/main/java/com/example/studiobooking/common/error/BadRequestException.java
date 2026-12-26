package com.example.studiobooking.common.error;

import org.springframework.http.HttpStatus;

/** 400 {@code bad-request}: the request couldn't be read, decided outside Spring MVC. Same words as inside it. */
public class BadRequestException extends ProblemException {

    public BadRequestException() {
        super(HttpStatus.BAD_REQUEST, "bad-request", "The request couldn’t be read. Check its format.");
    }
}
