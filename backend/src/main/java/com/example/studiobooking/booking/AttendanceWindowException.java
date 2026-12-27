package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.ProblemException;
import java.time.Instant;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** 422 outside the window of RULE-12, saying when marking is possible (FR-70). */
class AttendanceWindowException extends ProblemException {

    private final String member;
    private final Instant moment;

    private AttendanceWindowException(String type, String detail, String member, Instant moment) {
        super(HttpStatus.UNPROCESSABLE_CONTENT, type, detail);
        this.member = member;
        this.moment = moment;
    }

    static AttendanceWindowException notOpen(Instant from, String shown) {
        return new AttendanceWindowException(
                "attendance-window-not-open", "You can mark attendance from " + shown + ".", "markableFrom", from);
    }

    static AttendanceWindowException closed(Instant until, String shown) {
        return new AttendanceWindowException(
                "attendance-window-closed",
                "The 7-day window to change attendance ended on " + shown + ".",
                "markableUntil",
                until);
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of(member, moment.toString());
    }
}
