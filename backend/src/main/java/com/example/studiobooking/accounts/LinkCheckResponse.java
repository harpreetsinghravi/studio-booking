package com.example.studiobooking.accounts;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import org.jspecify.annotations.Nullable;

/** Contract schema LinkCheckResponse. Purpose and expiry are absent when the state is INVALID. */
@JsonInclude(JsonInclude.Include.NON_NULL)
record LinkCheckResponse(
        LinkState state,
        @Nullable LinkPurpose purpose,
        @Nullable Instant expiresAt) {

    static LinkCheckResponse invalid() {
        return new LinkCheckResponse(LinkState.INVALID, null, null);
    }
}
