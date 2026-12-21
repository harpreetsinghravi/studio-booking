package com.example.studiobooking.users;

import com.example.studiobooking.common.persistence.BaseEntity;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * A person who can sign in. State changes go through intention-revealing methods; there are no public setters.
 * Lockout: {@value #MAX_FAILED_ATTEMPTS} failures within {@link #FAILURE_WINDOW} lock the account for
 * {@link #LOCK_DURATION}. An administrator's manual lock (status LOCKED, no lockedUntil) has no expiry.
 */
@Entity
@Table(name = "users")
class User extends BaseEntity {

    static final int MAX_FAILED_ATTEMPTS = 5;
    static final Duration FAILURE_WINDOW = Duration.ofMinutes(15);
    static final Duration LOCK_DURATION = Duration.ofMinutes(15);

    @Column(nullable = false)
    private String email;

    @Column(nullable = false)
    private String displayName;

    @Column(nullable = false)
    private String passwordHash;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private UserStatus status;

    @ElementCollection(fetch = FetchType.LAZY)
    @CollectionTable(name = "user_roles", joinColumns = @JoinColumn(name = "user_id"))
    @Enumerated(EnumType.STRING)
    @Column(name = "role", nullable = false)
    private Set<Role> roles = new HashSet<>();

    @Column(nullable = false)
    private int failedLoginAttempts;

    private @Nullable Instant lastFailedLoginAt;

    private @Nullable Instant lockedUntil;

    protected User() {
        // for JPA
        this.email = "";
        this.displayName = "";
        this.passwordHash = "";
        this.status = UserStatus.ACTIVE;
    }

    User(String email, String displayName, Collection<Role> roles, String passwordHash) {
        this.email = normalizeEmail(email);
        this.displayName = displayName.strip();
        this.passwordHash = passwordHash;
        this.status = UserStatus.ACTIVE;
        this.roles.addAll(roles);
    }

    static String normalizeEmail(String email) {
        return email.strip().toLowerCase(java.util.Locale.ROOT);
    }

    void update(String displayName, Collection<Role> roles, UserStatus status) {
        this.displayName = displayName.strip();
        if (!this.roles.equals(EnumSet.copyOf(roles))) {
            this.roles.clear();
            this.roles.addAll(roles);
        }
        if (status != this.status) {
            this.status = status;
            resetLockout();
        }
    }

    /** True if sign-in must be refused now. A timed lock that has expired is lifted as a side effect. */
    boolean isLockedAt(Instant now) {
        if (status != UserStatus.LOCKED) {
            return false;
        }
        if (lockedUntil != null && !lockedUntil.isAfter(now)) {
            status = UserStatus.ACTIVE;
            resetLockout();
            return false;
        }
        return true;
    }

    void recordFailedLogin(Instant now) {
        if (lastFailedLoginAt == null || lastFailedLoginAt.isBefore(now.minus(FAILURE_WINDOW))) {
            failedLoginAttempts = 0;
        }
        failedLoginAttempts++;
        lastFailedLoginAt = now;
        if (failedLoginAttempts >= MAX_FAILED_ATTEMPTS && status == UserStatus.ACTIVE) {
            status = UserStatus.LOCKED;
            lockedUntil = now.plus(LOCK_DURATION);
        }
    }

    void recordSuccessfulLogin() {
        if (failedLoginAttempts > 0 || lastFailedLoginAt != null) {
            failedLoginAttempts = 0;
            lastFailedLoginAt = null;
        }
    }

    void changePasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    private void resetLockout() {
        failedLoginAttempts = 0;
        lastFailedLoginAt = null;
        lockedUntil = null;
    }

    public String getEmail() {
        return email;
    }

    public String getDisplayName() {
        return displayName;
    }

    String getPasswordHash() {
        return passwordHash;
    }

    public UserStatus getStatus() {
        return status;
    }

    public Set<Role> getRoles() {
        return Set.copyOf(roles);
    }

    int getFailedLoginAttempts() {
        return failedLoginAttempts;
    }

    @Nullable
    Instant getLockedUntil() {
        return lockedUntil;
    }
}
