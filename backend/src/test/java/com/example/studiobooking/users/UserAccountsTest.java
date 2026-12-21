package com.example.studiobooking.users;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

class UserAccountsTest {

    private final UserRepository users = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-20T10:00:00Z"), ZoneOffset.UTC);
    private UserAccounts accounts;
    private User ada;

    @BeforeEach
    void setUp() {
        when(encoder.encode(anyString())).thenReturn("{bcrypt}dummy");
        accounts = new UserAccounts(users, encoder, clock);
        ada = new User("ada@example.com", "Ada", Set.of(Role.USER), "{bcrypt}ada");
        ReflectionTestUtils.setField(ada, "id", UUID.randomUUID()); // normally assigned on persist
        when(users.findByEmail("ada@example.com")).thenReturn(Optional.of(ada));
    }

    @Test
    void unknownEmailIsRejectedAfterADummyHashCheck() {
        assertThat(accounts.authenticate("nobody@example.com", "whatever")).isInstanceOf(LoginOutcome.Rejected.class);
        verify(encoder).matches("whatever", "{bcrypt}dummy");
    }

    @Test
    void wrongPasswordIsRejectedAndCounted() {
        when(encoder.matches("wrong", "{bcrypt}ada")).thenReturn(false);

        assertThat(accounts.authenticate("ADA@example.com", "wrong")).isInstanceOf(LoginOutcome.Rejected.class);
        assertThat(ada.getFailedLoginAttempts()).isEqualTo(1);
    }

    @Test
    void correctPasswordOnDisabledAccountLooksLikeAWrongPassword() {
        ada.update("Ada", Set.of(Role.USER), UserStatus.DISABLED);
        when(encoder.matches("right", "{bcrypt}ada")).thenReturn(true);

        assertThat(accounts.authenticate("ada@example.com", "right")).isInstanceOf(LoginOutcome.Rejected.class);
    }

    @Test
    void lockIsRevealedOnlyWithTheCorrectPassword() {
        ada.update("Ada", Set.of(Role.USER), UserStatus.LOCKED);
        when(encoder.matches("right", "{bcrypt}ada")).thenReturn(true);
        when(encoder.matches("wrong", "{bcrypt}ada")).thenReturn(false);

        assertThat(accounts.authenticate("ada@example.com", "wrong")).isInstanceOf(LoginOutcome.Rejected.class);
        assertThat(accounts.authenticate("ada@example.com", "right")).isInstanceOf(LoginOutcome.Locked.class);
    }

    @Test
    void successReturnsTheAccountResetsFailuresAndUpgradesOldHashes() {
        ada.recordFailedLogin(clock.instant());
        when(encoder.matches("right", "{bcrypt}ada")).thenReturn(true);
        when(encoder.upgradeEncoding("{bcrypt}ada")).thenReturn(true);
        when(encoder.encode(eq("right"))).thenReturn("{argon2}new");

        var outcome = accounts.authenticate("ada@example.com", "right");

        assertThat(outcome)
                .isInstanceOfSatisfying(
                        LoginOutcome.Authenticated.class,
                        ok -> assertThat(ok.account().email()).isEqualTo("ada@example.com"));
        assertThat(ada.getFailedLoginAttempts()).isZero();
        assertThat(ada.getPasswordHash()).isEqualTo("{argon2}new");
    }
}
