package com.example.studiobooking.accounts;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema CustomerContact: who to write to about a booking, and what a roster shows of a customer (FR-67,
 * FR-90). Never printed: it is all personal data.
 */
public record CustomerContact(
        UUID id, String name, String email, @Nullable String phone) {

    @Override
    public String toString() {
        return "CustomerContact";
    }
}
