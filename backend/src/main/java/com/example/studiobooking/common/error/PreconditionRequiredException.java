package com.example.studiobooking.common.error;

import org.springframework.http.HttpStatus;

/** 428: an update was sent without If-Match. */
public class PreconditionRequiredException extends ProblemException {

    public PreconditionRequiredException() {
        super(
                HttpStatus.PRECONDITION_REQUIRED,
                "if-match-required",
                "Send the If-Match header with the ETag of the version you edited.");
    }
}
