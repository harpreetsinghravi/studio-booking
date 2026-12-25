package com.example.studiobooking.common.web;

import java.util.Optional;
import java.util.UUID;

/**
 * A UUID written out whole ({@code format: uuid}). {@link UUID#fromString} fills up shortened ids such as
 * {@code 1-1-1-1-1}, and takes some text of 36 characters for another id, so only the text it would write is taken.
 */
public final class WholeUuid {

    private static final int LENGTH = 36;

    private WholeUuid() {}

    public static Optional<UUID> parse(String text) {
        if (text.length() != LENGTH) {
            return Optional.empty();
        }
        try {
            var id = UUID.fromString(text);
            return id.toString().equalsIgnoreCase(text) ? Optional.of(id) : Optional.empty();
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
