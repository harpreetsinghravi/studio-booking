package com.example.studiobooking.common.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import org.jspecify.annotations.Nullable;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * The delegating encoder, extended for passwords longer than bcrypt's 72-byte input (ADR-008):
 * <ul>
 *   <li>up to 72 UTF-8 bytes: the delegating encoder's default, {@code {bcrypt}};
 *   <li>longer: bcrypt over base64(SHA-256(password)), 44 ASCII characters with no NUL byte, stored as
 *       {@code {bcrypt-sha256}}. Nothing is truncated.
 * </ul>
 * Verification follows the stored id. A long password can never match a {@code {bcrypt}} hash, but it costs one
 * bcrypt comparison all the same, so a wrong one answers like any other (also against the dummy hash, FR-16).
 */
public final class LongPasswordEncoder implements PasswordEncoder {

    private static final int BCRYPT_MAX_BYTES = 72;
    private static final String PREHASHED = "{bcrypt-sha256}";
    private static final String BCRYPT = "{bcrypt}";

    private final PasswordEncoder delegating = PasswordEncoderFactories.createDelegatingPasswordEncoder();
    private final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();

    @Override
    public @Nullable String encode(@Nullable CharSequence rawPassword) {
        if (rawPassword == null || !isLong(rawPassword)) {
            return delegating.encode(rawPassword);
        }
        return PREHASHED + bcrypt.encode(prehash(rawPassword));
    }

    @Override
    public boolean matches(@Nullable CharSequence rawPassword, @Nullable String encodedPassword) {
        if (rawPassword != null && encodedPassword != null) {
            if (encodedPassword.startsWith(PREHASHED)) {
                return bcrypt.matches(prehash(rawPassword), encodedPassword.substring(PREHASHED.length()));
            }
            if (encodedPassword.startsWith(BCRYPT) && isLong(rawPassword)) {
                bcrypt.matches(prehash(rawPassword), encodedPassword.substring(BCRYPT.length()));
                return false;
            }
        }
        return delegating.matches(rawPassword, encodedPassword);
    }

    @Override
    public boolean upgradeEncoding(@Nullable String encodedPassword) {
        if (encodedPassword != null && encodedPassword.startsWith(PREHASHED)) {
            return bcrypt.upgradeEncoding(encodedPassword.substring(PREHASHED.length()));
        }
        return delegating.upgradeEncoding(encodedPassword);
    }

    private static boolean isLong(CharSequence password) {
        return password.toString().getBytes(StandardCharsets.UTF_8).length > BCRYPT_MAX_BYTES;
    }

    private static String prehash(CharSequence password) {
        try {
            var digest = MessageDigest.getInstance("SHA-256")
                    .digest(password.toString().getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available", e);
        }
    }
}
