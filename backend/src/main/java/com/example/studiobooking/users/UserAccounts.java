package com.example.studiobooking.users;

import java.time.Clock;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Credential checks for the auth module (OWASP Authentication Cheat Sheet):
 * <ul>
 *   <li>the password is verified first, so lock and disabled states are never revealed to someone without it;
 *   <li>unknown emails still run a hash comparison, so response time doesn't reveal which emails exist;
 *   <li>failures are counted and lock the account (see {@link User}); a success resets the count;
 *   <li>hashes made with an outdated encoder are upgraded on successful sign-in.
 * </ul>
 */
@Service
@Transactional
public class UserAccounts {

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final String dummyHash;

    UserAccounts(UserRepository users, PasswordEncoder passwordEncoder, Clock clock) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.dummyHash = passwordEncoder.encode("not-a-real-password-" + UUID.randomUUID());
    }

    public LoginOutcome authenticate(String email, String rawPassword) {
        var found = users.findByEmail(User.normalizeEmail(email));
        if (found.isEmpty()) {
            passwordEncoder.matches(rawPassword, dummyHash);
            return new LoginOutcome.Rejected();
        }
        var user = found.get();
        var now = clock.instant();
        if (!passwordEncoder.matches(rawPassword, user.getPasswordHash())) {
            user.recordFailedLogin(now);
            return new LoginOutcome.Rejected();
        }
        if (user.getStatus() == UserStatus.DISABLED) {
            return new LoginOutcome.Rejected();
        }
        if (user.isLockedAt(now)) {
            return new LoginOutcome.Locked();
        }
        user.recordSuccessfulLogin();
        if (passwordEncoder.upgradeEncoding(user.getPasswordHash())) {
            user.changePasswordHash(passwordEncoder.encode(rawPassword));
        }
        return new LoginOutcome.Authenticated(toAccount(user));
    }

    /** The account if it may still use the app (ACTIVE). Used by /auth/me to drop sessions of disabled users. */
    @Transactional(readOnly = true)
    public Optional<UserAccount> findActive(UUID id) {
        return users.findById(id)
                .filter(user -> user.getStatus() == UserStatus.ACTIVE)
                .map(UserAccounts::toAccount);
    }

    private static UserAccount toAccount(User user) {
        return new UserAccount(
                Objects.requireNonNull(user.getId()), user.getEmail(), user.getDisplayName(), user.getRoles());
    }
}
