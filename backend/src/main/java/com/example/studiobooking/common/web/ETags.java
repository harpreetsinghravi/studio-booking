package com.example.studiobooking.common.web;

import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.PreconditionRequiredException;
import org.jspecify.annotations.Nullable;

/** Optimistic-locking ETags: {@code "<version>"}. Missing If-Match → 428, unparseable or stale → 412. */
public final class ETags {

    private ETags() {}

    public static String of(long version) {
        return "\"" + version + "\"";
    }

    public static long requireVersion(@Nullable String ifMatch) {
        if (ifMatch == null || ifMatch.isBlank()) {
            throw new PreconditionRequiredException();
        }
        var value = ifMatch.strip();
        if (value.startsWith("W/")) {
            value = value.substring(2);
        }
        if (value.length() < 3 || !value.startsWith("\"") || !value.endsWith("\"")) {
            throw new PreconditionFailedException();
        }
        try {
            return Long.parseLong(value.substring(1, value.length() - 1));
        } catch (NumberFormatException e) {
            throw new PreconditionFailedException();
        }
    }
}
