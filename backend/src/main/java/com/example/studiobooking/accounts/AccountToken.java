package com.example.studiobooking.accounts;

import com.example.studiobooking.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * A single-use emailed link (ADR-004). Only the SHA-256 of the token is stored, so a database copy can't be used
 * to open a link. The account is referenced by id (same module, no lazy association to load by accident).
 */
@Entity
@Table(name = "account_tokens")
class AccountToken extends BaseEntity {

    @Column(nullable = false, updatable = false)
    private UUID accountId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false)
    private LinkPurpose purpose;

    @Column(nullable = false, updatable = false)
    private byte[] tokenHash;

    @Column(nullable = false, updatable = false)
    private Instant expiresAt;

    /** The address a CHANGE_EMAIL link confirms; null for every other purpose. */
    @Column(updatable = false)
    private @Nullable String newEmail;

    private @Nullable Instant consumedAt;

    private @Nullable Instant supersededAt;

    protected AccountToken() {
        // for JPA
        this.accountId = new UUID(0L, 0L);
        this.purpose = LinkPurpose.SET_PASSWORD;
        this.tokenHash = new byte[0];
        this.expiresAt = Instant.EPOCH;
    }

    AccountToken(UUID accountId, LinkPurpose purpose, byte[] tokenHash, Instant expiresAt) {
        this.accountId = accountId;
        this.purpose = purpose;
        this.tokenHash = tokenHash.clone();
        this.expiresAt = expiresAt;
    }

    static AccountToken emailChange(UUID accountId, String newEmail, byte[] tokenHash, Instant expiresAt) {
        var token = new AccountToken(accountId, LinkPurpose.CHANGE_EMAIL, tokenHash, expiresAt);
        token.newEmail = newEmail;
        return token;
    }

    @Nullable
    String getNewEmail() {
        return newEmail;
    }

    /** What the link's holder may do with it at {@code now}. A link is valid while now is before expires_at. */
    LinkState stateAt(Instant now) {
        if (consumedAt != null) {
            return LinkState.USED;
        }
        if (supersededAt != null) {
            return LinkState.SUPERSEDED;
        }
        return now.isBefore(expiresAt) ? LinkState.VALID : LinkState.EXPIRED;
    }

    void consume(Instant now) {
        this.consumedAt = now;
    }

    UUID getAccountId() {
        return accountId;
    }

    LinkPurpose getPurpose() {
        return purpose;
    }

    Instant getExpiresAt() {
        return expiresAt;
    }
}
