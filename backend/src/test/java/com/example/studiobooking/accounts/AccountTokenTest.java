package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Link lifetimes are elapsed time and a link is valid while now is before expires_at (ADR-003, dev-plan 0a). */
class AccountTokenTest {

    private static final Instant ISSUED = Instant.parse("2027-01-04T09:00:00Z");

    private AccountToken token() {
        return new AccountToken(
                UUID.randomUUID(),
                LinkPurpose.SET_PASSWORD,
                new byte[32],
                ISSUED.plus(StaffInvitations.SET_PASSWORD_LIFETIME));
    }

    @Test
    @DisplayName("AC-01.3 a set-password link sent 72 hours and 1 minute ago has expired")
    void should_beExpiredAfterSeventyTwoHoursAndAMinute() {
        assertThat(token().stateAt(ISSUED.plus(Duration.ofHours(72)).plus(Duration.ofMinutes(1))))
                .isEqualTo(LinkState.EXPIRED);
    }

    @Test
    @DisplayName("AC-01.3 the link is valid 1 second before expires_at and expired at expires_at")
    void should_expireExactlyAtTheBoundary() {
        var expiresAt = ISSUED.plus(Duration.ofHours(72));

        assertThat(token().stateAt(expiresAt.minusSeconds(1))).isEqualTo(LinkState.VALID);
        assertThat(token().stateAt(expiresAt)).isEqualTo(LinkState.EXPIRED);
        assertThat(token().stateAt(expiresAt.plusSeconds(1))).isEqualTo(LinkState.EXPIRED);
    }

    @Test
    @DisplayName("FR-75 a used link reports USED, even after it would also have expired")
    void should_reportUsedBeforeExpired() {
        var token = token();
        token.consume(ISSUED.plusSeconds(5));

        assertThat(token.stateAt(ISSUED.plus(Duration.ofDays(10)))).isEqualTo(LinkState.USED);
    }
}
