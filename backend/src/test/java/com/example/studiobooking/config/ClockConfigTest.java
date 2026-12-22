package com.example.studiobooking.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class ClockConfigTest {

    @Test
    @DisplayName("the application clock has the database's precision, also where the system clock gives nanoseconds")
    void should_giveMicroseconds() {
        var linux = Clock.fixed(Instant.parse("2026-12-22T22:49:40.401076174Z"), ZoneOffset.UTC);

        assertThat(ClockConfig.databasePrecision(linux).instant())
                .isEqualTo(Instant.parse("2026-12-22T22:49:40.401076Z"));
        assertThat(new ClockConfig().clock().instant().getNano() % 1_000).isZero();
    }
}
