package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.ProblemException;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** FR-38: past the cancel-by time the customer is sent to the studio, with its phone number. */
class TooLateToCancelException extends ProblemException {

    private final String studioPhone;

    TooLateToCancelException(String studioPhone) {
        super(
                HttpStatus.UNPROCESSABLE_CONTENT,
                "too-late-to-cancel",
                "Too late to cancel online. Please contact the studio.");
        this.studioPhone = studioPhone;
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("studioPhone", studioPhone);
    }
}
