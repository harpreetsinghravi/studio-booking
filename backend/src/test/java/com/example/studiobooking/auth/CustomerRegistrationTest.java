package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.CustomerSignUps;
import com.example.studiobooking.accounts.EmailConfirmations;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.dao.CannotAcquireLockException;

class CustomerRegistrationTest {

    private static final String IP = "203.0.113.7";

    private final Clock clock = Clock.fixed(Instant.parse("2027-01-12T09:00:00Z"), ZoneOffset.UTC);
    private final CustomerSignUps signUps = mock(CustomerSignUps.class);
    private final EmailConfirmations confirmations = mock(EmailConfirmations.class);
    private final AbuseLimiter limiter = new AbuseLimiter(clock, new AbuseLimitProperties(2));
    private final CustomerRegistration registration = new CustomerRegistration(signUps, confirmations, limiter, clock);

    private static SignUpRequest request() {
        return new SignUpRequest("Eve Novak", "eve@example.com", "kiln-glaze-22xq", null, true);
    }

    @Test
    @DisplayName("NFR-12 sign-ups are limited per IP address, apart from resends and sign-in")
    void should_limitSignUpsPerAddress() {
        when(signUps.signUp(any(), any(), any(), any()))
                .thenReturn(new CustomerSignUps.SignedUp(UUID.randomUUID(), AccountStatus.UNCONFIRMED));
        registration.signUp(request(), IP);
        registration.signUp(request(), IP);

        assertThatThrownBy(() -> registration.signUp(request(), IP))
                .isInstanceOfSatisfying(
                        RateLimitedException.class,
                        e -> assertThat(e.retryAfterSeconds()).isEqualTo(900));

        verify(signUps, times(2)).signUp(any(), any(), any(), any());
        registration.signUp(request(), "203.0.113.8");
        registration.resend(null, null, IP);
        assertThat(limiter.acquireIp(IP)).isEmpty();
    }

    @Test
    @DisplayName("NFR-12 resends are limited per IP address whoever they are for")
    void should_limitResendsPerAddress() {
        when(confirmations.pendingFor(any(), any())).thenReturn(Optional.empty());
        registration.resend(null, null, IP);
        registration.resend(null, null, IP);

        assertThatThrownBy(() -> registration.resend(null, null, IP)).isInstanceOf(RateLimitedException.class);
    }

    @Test
    @DisplayName("NFR-12 a resend that fails gives its place in the hourly five back")
    void should_releaseThePlaceWhenResendFails() {
        var id = UUID.randomUUID();
        when(confirmations.pendingFor(any(), any()))
                .thenReturn(Optional.of(new EmailConfirmations.PendingConfirmation(id, "eve@example.com")));
        doThrow(new CannotAcquireLockException("held")).when(confirmations).resend(id);
        var many = new CustomerRegistration(
                signUps, confirmations, new AbuseLimiter(clock, new AbuseLimitProperties(100)), clock);

        for (int i = 0; i < 8; i++) {
            assertThatThrownBy(() -> many.resend(null, id, IP)).isInstanceOf(CannotAcquireLockException.class);
        }

        verify(confirmations, times(8)).resend(id);
    }
}
