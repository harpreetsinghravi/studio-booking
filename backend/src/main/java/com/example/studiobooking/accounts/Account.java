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

    private @Nullable String phone;

    /** The latest 18+ confirmation; the 7 days of an unfinished sign-up count from it (FR-89). */
    private @Nullable Instant adultConfirmedAt;

    private @Nullable Instant emailConfirmedAt;

    // Written only by CustomerActivity and AccountCredentials with SQL (no version bump); mapped for validation.
    @SuppressWarnings("unused")
    private @Nullable Instant lastSignInAt;

    // The three below are written only with SQL (activity and the daily run), never with the entity, so that an edit
    // of the account loaded before a booking can't put an old value back (RULE-17, FR-96).
    @SuppressWarnings("unused")
    @Column(insertable = false, updatable = false)
    private @Nullable Instant lastBookingAt;

    @SuppressWarnings("unused")
    @Column(insertable = false, updatable = false)
    private @Nullable Instant inactivityWarnedAt;

    @SuppressWarnings("unused")
    @Column(insertable = false, updatable = false)
    private @Nullable Instant deletionDueAt;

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
     * A customer who has just signed up and not yet used the emailed link (FR-09): no password until then. {@code now}
     * is the record of the 18+ confirmation. There is no way to ask for another role or status.
     */
    static Account unconfirmedCustomer(String name, String email, @Nullable String phone, Instant now) {
        var account = new Account(Role.CUSTOMER, AccountStatus.UNCONFIRMED, name, email);
        account.phone = blankAsNull(phone);
        account.adultConfirmedAt = now;
        return account;
    }

    /** A repeated sign-up replaces what the earlier one stored (FR-11); it may have been a stranger's. */
    void signUpAgain(String newName, @Nullable String newPhone, Instant now) {
        requireUnconfirmedCustomer();
        this.name = newName.strip();
        this.phone = blankAsNull(newPhone);
        this.adultConfirmedAt = now;
    }

    /**
     * The first password, chosen through the emailed link (FR-12): it proves the mailbox, and whoever chose it has
     * just confirmed being 18 or older and agreed to the terms.
     */
    void activateCustomer(String passwordHash, Instant now) {
        requireUnconfirmedCustomer();
        this.passwordHash = passwordHash;
        this.status = AccountStatus.ACTIVE;
        this.emailConfirmedAt = now;
        this.adultConfirmedAt = now;
    }

    /** The customer corrects their own details (FR-23). An unchanged value changes nothing, the version included. */
    void correctDetails(String newName, @Nullable String newPhone) {
        if (role != Role.CUSTOMER) {
            throw new IllegalStateException("Only a customer corrects these details");
        }
        this.name = newName.strip();
        this.phone = blankAsNull(newPhone);
    }

    @Nullable
    String getPhone() {
        return phone;
    }

    boolean isUnconfirmedCustomer() {
        return role == Role.CUSTOMER && status == AccountStatus.UNCONFIRMED;
    }

    private void requireUnconfirmedCustomer() {
        if (!isUnconfirmedCustomer()) {
            throw new IllegalStateException("The account is not an Unconfirmed customer");
        }
    }

    private static @Nullable String blankAsNull(@Nullable String value) {
        return value == null || value.isBlank() ? null : value;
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

    /**
     * A new password, through a reset link (FR-21) or changed while signed in (FR-25): every session signed in under
     * the old epoch ends.
     */
    void resetPassword(String passwordHash) {
        if (status != AccountStatus.ACTIVE) {
            throw new IllegalStateException("Only an Active account can reset its password");
        }
        this.passwordHash = passwordHash;
        this.sessionEpoch++;
    }

    /** The new address has proven itself through its link (FR-24). Sessions go on: they hold no address. */
    void changeEmail(String newEmail) {
        if (role != Role.CUSTOMER || status != AccountStatus.ACTIVE) {
            throw new IllegalStateException("Only an Active customer changes the address");
        }
        this.email = normalizeEmail(newEmail);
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

    /** Whether the account may sign in and hold a session (FR-15): Active accounts only. */
    boolean maySignIn() {
        return status == AccountStatus.ACTIVE && passwordHash != null;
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
