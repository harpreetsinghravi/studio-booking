package com.example.studiobooking.config;

import com.example.studiobooking.common.time.StudioTime;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Business code takes time from this Clock (never Instant.now()), so tests can fix it. */
@Configuration(proxyBeanMethods = false)
class ClockConfig {

    @Bean
    Clock clock() {
        return databasePrecision(Clock.systemUTC());
    }

    /** The studio's time rules (ADR-003), in the studio's zone whatever the server's is. */
    @Bean
    StudioTime studioTime(@Value("${app.studio.time-zone:America/New_York}") ZoneId zone) {
        return new StudioTime(zone);
    }

    /**
     * PostgreSQL stores microseconds, a Linux clock gives nanoseconds: without this, the answer to a change shows a
     * slightly different time than every later read (never on macOS, whose clock has microseconds only).
     */
    static Clock databasePrecision(Clock clock) {
        return Clock.tick(clock, Duration.ofNanos(1_000));
    }
}
