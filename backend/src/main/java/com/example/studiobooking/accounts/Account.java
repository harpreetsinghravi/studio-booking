package com.example.studiobooking.accounts;

import com.example.studiobooking.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * A person who can sign in: customer or staff (ADR-004). State changes go through intention-revealing methods;
 * there are no public setters. The database CHECKs and the role-kind trigger back every rule stated here.
 */
@Entity
@Table(name = "accounts")
class Account extends BaseEntity {

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Role role;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private AccountStatus status;

    @Column(nullable = false)
    private String name;

    private @Nullable String email;

    private @Nullable String passwordHash;

    @Column(updatable = false)
    private @Nullable String phone;

    @Column(updatable = false)
    private @Nullable Instant adultConfirmedAt;

    private @Nullable Instant emailConfirmedAt;

    // Written only by AccountRepository.recordSignIn (no version bump); mapped so Hibernate validates the column.
    @SuppressWarnings("unused")
    private @Nullable Instant lastSignInAt;

    @Column(nullable = false)
    private int sessionEpoch;

    private @Nullable Instant deactivatedAt;

    protected Account() {
        // for JPA
        this.role = Role.CUSTOMER;
        this.status = AccountStatus.UNCONFIRMED;
        this.name = "";
    }

    private Account(Role role, AccountStatus status, String name, String email) {
        this.role = role;
        this.status = status;
        this.name = name.strip();
        this.email = normalizeEmail(email);
    }

    /** A staff member who has been invited and has no password yet (FR-74). */
    static Account invitedStaff(String name, String email, Role role) {
        if (!role.isStaff()) {
            throw new IllegalArgumentException("Not a staff role: " + role);
        }
        return new Account(role, AccountStatus.INVITED, name, email);
    }

    /**
     * A customer who has just signed up and not yet confirmed their address (FR-09). {@code now} is the record of the
     * 18+ confirmation. There is no way to ask for another role or status.
     */
    static Account unconfirmedCustomer(
            String name, String email, String passwordHash, @Nullable String phone, Instant now) {
        var account = new Account(Role.CUSTOMER, AccountStatus.UNCONFIRMED, name, email);
        account.passwordHash = passwordHash;
        account.phone = phone == null || phone.isBlank() ? null : phone;
        account.adultConfirmedAt = now;
        return account;
    }

    /** The customer proved the address is theirs (FR-12). Sessions stay: nothing about access is taken away. */
    void confirmEmail(Instant now) {
        if (role != Role.CUSTOMER || status != AccountStatus.UNCONFIRMED) {
            throw new IllegalStateException("Only an Unconfirmed customer can confirm an address");
        }
        this.status = AccountStatus.ACTIVE;
        this.emailConfirmedAt = now;
    }

    static String normalizeEmail(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    /** First password of an Invited staff member: the account becomes Active (FR-75). */
    void activateWithPassword(String passwordHash) {
        if (status != AccountStatus.INVITED) {
            throw new IllegalStateException("Only an Invited account can be activated");
        }
        this.passwordHash = passwordHash;
        this.status = AccountStatus.ACTIVE;
    }

    /** A new password through a reset link (FR-21): every session signed in under the old epoch ends. */
    void resetPassword(String passwordHash) {
        if (status != AccountStatus.ACTIVE) {
            throw new IllegalStateException("Only an Active account can reset its password");
        }
        this.passwordHash = passwordHash;
        this.sessionEpoch++;
    }

    /** Staff only, between the two staff roles. The session filter applies it from the next request (FR-79). */
    void changeStaffRole(Role newRole) {
        if (!role.isStaff() || !newRole.isStaff()) {
            throw new IllegalStateException("Only staff can change between staff roles");
        }
        this.role = newRole;
    }

    /** Permanent (FR-77): the address and password are erased, the name stays, every session ends. */
    void deactivate(Instant now) {
        if (!role.isStaff() || status == AccountStatus.DEACTIVATED) {
            throw new IllegalStateException("Only a staff account that isn't deactivated yet can be deactivated");
        }
        this.status = AccountStatus.DEACTIVATED;
        this.email = null;
        this.passwordHash = null;
        this.deactivatedAt = now;
        this.sessionEpoch++;
    }

    /** Whether the account may sign in at all (FR-15): Active accounts, and Unconfirmed customers. */
    boolean maySignIn() {
        return passwordHash != null
                && (status == AccountStatus.ACTIVE || (role == Role.CUSTOMER && status == AccountStatus.UNCONFIRMED));
    }

    /** For accounts read from the database, which always have one. */
    UUID requireId() {
        return Objects.requireNonNull(getId());
    }

    public Role getRole() {
        return role;
    }

    public AccountStatus getStatus() {
        return status;
    }

    public String getName() {
        return name;
    }

    public @Nullable String getEmail() {
        return email;
    }

    /** When the customer confirmed the address; counts as account activity (RULE-17). */
    @Nullable
    Instant getEmailConfirmedAt() {
        return emailConfirmedAt;
    }

    @Nullable
    String getPasswordHash() {
        return passwordHash;
    }

    public int getSessionEpoch() {
        return sessionEpoch;
    }

    public @Nullable Instant getDeactivatedAt() {
        return deactivatedAt;
    }
}
