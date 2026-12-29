package com.example.studiobooking.accounts;

import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema MyProfile. {@code pendingEmail} stays null until the email change is built. */
record MyProfile(
        UUID id,
        String name,
        String email,
        @Nullable String phone,
        AccountStatus status,
        @Nullable String pendingEmail,
        Instant createdAt,
        long version) {

    static MyProfile of(Account account) {
        return new MyProfile(
                account.requireId(),
                account.getName(),
                java.util.Objects.requireNonNull(account.getEmail()),
                account.getPhone(),
                account.getStatus(),
                null,
                java.util.Objects.requireNonNull(account.getCreatedAt()),
                java.util.Objects.requireNonNull(account.getVersion()));
    }

    @Override
    public String toString() {
        return "MyProfile[id=" + id + "]";
    }
}
