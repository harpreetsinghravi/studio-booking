package com.example.studiobooking.accounts;

import com.fasterxml.jackson.annotation.JsonInclude;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import org.jspecify.annotations.Nullable;

/**
 * Contract schema LinkCheckResponse. Purpose and expiry are absent when the state is INVALID; the address is there
 * only for a VALID link that sets a password.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record LinkCheckResponse(
        LinkState state,
        @Nullable LinkPurpose purpose,
        @Nullable Instant expiresAt,
        @Schema(format = "email") @Nullable String email) {

    static LinkCheckResponse invalid() {
        return new LinkCheckResponse(LinkState.INVALID, null, null, null);
    }

    /** Spring logs response bodies at DEBUG: never the address (NFR-16). */
    @Override
    public String toString() {
        return "LinkCheckResponse[state=" + state + ", purpose=" + purpose + "]";
    }
}
