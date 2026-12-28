package com.example.studiobooking.accounts;

import java.util.UUID;

/** Contract schema CustomerMatch: name and email, nothing else (FR-71). Never printed: it is personal data. */
public record CustomerMatch(UUID id, String name, String email) {

    @Override
    public String toString() {
        return "CustomerMatch";
    }
}
