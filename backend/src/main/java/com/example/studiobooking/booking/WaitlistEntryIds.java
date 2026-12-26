package com.example.studiobooking.booking;

import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.web.WholeUuid;
import java.util.UUID;

/** Waitlist entry ids from a path. Anything that is not a whole UUID names no entry: 404, as an unknown one. */
final class WaitlistEntryIds {

    private WaitlistEntryIds() {}

    static UUID parse(String value) {
        return WholeUuid.parse(value).orElseThrow(WaitlistEntryIds::notFound);
    }

    /** One answer for "no such entry" and "not yours", with nothing about the entry (FR-35, AC-27.3). */
    static NotFoundException notFound() {
        return new NotFoundException("This waitlist entry doesn’t exist.");
    }
}
