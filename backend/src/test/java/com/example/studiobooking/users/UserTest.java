package com.example.studiobooking.users;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import org.junit.jupiter.api.Test;

class UserTest {

    private static final Instant T0 = Instant.parse("2026-12-20T10:00:00Z");

    private static User user() {
        return new User("  Ada@Example.COM ", " Ada Lovelace ", Set.of(Role.USER), "{bcrypt}hash");
    }

    @Test
    void normalisesEmailAndName() {
        var user = user();
        assertThat(user.getEmail()).isEqualTo("ada@example.com");
        assertThat(user.getDisplayName()).isEqualTo("Ada Lovelace");
        assertThat(user.getStatus()).isEqualTo(UserStatus.ACTIVE);
    }

    @Test
    void locksAfterFiveFailuresWithinTheWindow() {
        var user = user();
        for (int i = 0; i < 4; i++) {
            user.recordFailedLogin(T0.plusSeconds(i));
        }
        assertThat(user.getStatus()).isEqualTo(UserStatus.ACTIVE);

        user.recordFailedLogin(T0.plusSeconds(5));

        assertThat(user.getStatus()).isEqualTo(UserStatus.LOCKED);
        assertThat(user.getLockedUntil()).isEqualTo(T0.plusSeconds(5).plus(User.LOCK_DURATION));
        assertThat(user.isLockedAt(T0.plusSeconds(60))).isTrue();
    }

    @Test
    void failuresOutsideTheWindowStartANewCount() {
        var user = user();
        for (int i = 0; i < 4; i++) {
            user.recordFailedLogin(T0);
        }
        user.recordFailedLogin(T0.plus(User.FAILURE_WINDOW).plusSeconds(1));

        assertThat(user.getStatus()).isEqualTo(UserStatus.ACTIVE);
        assertThat(user.getFailedLoginAttempts()).isEqualTo(1);
    }

    @Test
    void timedLockLiftsItselfWhenItExpires() {
        var user = user();
        for (int i = 0; i < 5; i++) {
            user.recordFailedLogin(T0);
        }

        assertThat(user.isLockedAt(T0.plus(User.LOCK_DURATION))).isFalse();
        assertThat(user.getStatus()).isEqualTo(UserStatus.ACTIVE);
        assertThat(user.getFailedLoginAttempts()).isZero();
    }

    @Test
    void manualLockHasNoExpiry() {
        var user = user();
        user.update("Ada", Set.of(Role.USER), UserStatus.LOCKED);

        assertThat(user.isLockedAt(T0.plus(Duration.ofDays(365)))).isTrue();
    }

    @Test
    void reactivatingClearsLockout() {
        var user = user();
        for (int i = 0; i < 5; i++) {
            user.recordFailedLogin(T0);
        }
        user.update("Ada", Set.of(Role.USER), UserStatus.ACTIVE);

        assertThat(user.getLockedUntil()).isNull();
        assertThat(user.getFailedLoginAttempts()).isZero();
    }

    @Test
    void updateReplacesRolesOnlyWhenTheyChange() {
        var user = user();
        user.update("Ada", Set.of(Role.ADMIN, Role.USER), UserStatus.ACTIVE);
        assertThat(user.getRoles()).containsExactlyInAnyOrder(Role.ADMIN, Role.USER);
    }
}
