package com.example.studiobooking.accounts;

import com.example.studiobooking.common.security.CurrentActor;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Issues and looks up emailed link tokens (ADR-004 §3). A token is 32 random bytes from {@link SecureRandom}, sent
 * as base64url (43 characters) in the URL fragment, and stored only as its SHA-256.
 */
@Component
class AccountTokens {

    static final int TOKEN_BYTES = 32;

    private final AccountTokenRepository tokens;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    AccountTokens(AccountTokenRepository tokens, Clock clock) {
        this.tokens = tokens;
        this.clock = clock;
    }

    /** Supersedes the account's open tokens of this purpose and returns the new raw token (shown once, by email). */
    @Transactional(propagation = Propagation.MANDATORY)
    String issue(UUID accountId, LinkPurpose purpose, Duration lifetime) {
        var now = clock.instant();
        supersedeOpen(accountId, purpose);
        var raw = newToken();
        tokens.saveAndFlush(new AccountToken(accountId, purpose, sha256(raw), now.plus(lifetime)));
        return encode(raw);
    }

    /** As {@link #issue}, for a link that confirms this new address (FR-24). */
    @Transactional(propagation = Propagation.MANDATORY)
    String issueEmailChange(UUID accountId, String newEmail, Duration lifetime) {
        var now = clock.instant();
        supersedeOpen(accountId, LinkPurpose.CHANGE_EMAIL);
        var raw = newToken();
        tokens.saveAndFlush(AccountToken.emailChange(accountId, newEmail, sha256(raw), now.plus(lifetime)));
        return encode(raw);
    }

    /** The new address of a change that can still be confirmed, if any. */
    Optional<String> pendingEmail(UUID accountId) {
        return tokens.findPendingEmail(accountId, clock.instant()).stream().findFirst();
    }

    private byte[] newToken() {
        var raw = new byte[TOKEN_BYTES];
        random.nextBytes(raw);
        return raw;
    }

    private static String encode(byte[] raw) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    int supersedeOpen(UUID accountId, LinkPurpose purpose) {
        return tokens.supersedeOpen(accountId, purpose, clock.instant(), CurrentActor.id());
    }

    @Transactional(propagation = Propagation.MANDATORY)
    int supersedeAllOpen(UUID accountId) {
        return tokens.supersedeAllOpen(accountId, clock.instant(), CurrentActor.id());
    }

    Optional<UUID> accountIdOf(String token) {
        return hashOf(token).flatMap(tokens::findAccountIdByTokenHash);
    }

    Optional<AccountToken> find(String token) {
        return hashOf(token).flatMap(tokens::findByTokenHash);
    }

    Optional<LinkedAccount> findWithAccount(String token) {
        return hashOf(token).flatMap(tokens::findWithAccount);
    }

    Optional<AccountToken> findForUpdate(String token) {
        return hashOf(token).flatMap(tokens::findByTokenHashForUpdate);
    }

    private static Optional<byte[]> hashOf(String token) {
        try {
            var raw = Base64.getUrlDecoder().decode(token.getBytes(StandardCharsets.US_ASCII));
            return Optional.of(sha256(raw));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    private static byte[] sha256(byte[] value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available", e);
        }
    }
}
