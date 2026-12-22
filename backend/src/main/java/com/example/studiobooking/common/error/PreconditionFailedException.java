package com.example.studiobooking.common.error;

import org.springframework.http.HttpStatus;

/** 412: the If-Match ETag no longer matches (someone else saved first). */
public class PreconditionFailedException extends ProblemException {

    public PreconditionFailedException() {
        super(
                HttpStatus.PRECONDITION_FAILED,
                "stale-version",
                "Someone else changed this record after you opened it. Reload to see their changes.");
    }
}
