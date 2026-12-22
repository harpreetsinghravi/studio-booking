package com.example.studiobooking.common.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;

/** ADR-008. */
class LongPasswordEncoderTest {

    private final LongPasswordEncoder encoder = new LongPasswordEncoder();

    private static final String BYTES_72 = "a".repeat(72);
    private static final String BYTES_73 = "a".repeat(73);

    @Test
    @DisplayName("ADR-008 72 bytes stay {bcrypt}; 73 are pre-hashed, and every byte counts")
    void should_switchAt73Bytes() {
        assertThat(encoder.encode(BYTES_72)).startsWith("{bcrypt}");
        var stored = encoder.encode(BYTES_73);

        assertThat(stored).startsWith("{bcrypt-sha256}");
        assertThat(encoder.matches(BYTES_73, stored)).isTrue();
        assertThat(encoder.matches(BYTES_72, stored)).isFalse();
        assertThat(encoder.matches(BYTES_73 + "b", stored)).isFalse();
    }

    @Test
    @DisplayName("ADR-008 hashes made by the delegating encoder before still verify and need no upgrade")
    void should_verifyExistingHashes() {
        var existing =
                PasswordEncoderFactories.createDelegatingPasswordEncoder().encode("terracotta glaze kiln 22");

        assertThat(encoder.matches("terracotta glaze kiln 22", existing)).isTrue();
        assertThat(encoder.matches(BYTES_73, existing)).isFalse();
        assertThat(encoder.upgradeEncoding(existing)).isFalse();
        assertThat(encoder.upgradeEncoding(encoder.encode(BYTES_73))).isFalse();
    }
}
