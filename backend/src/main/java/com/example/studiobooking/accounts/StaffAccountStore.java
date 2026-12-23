package com.example.studiobooking.accounts;

import com.example.studiobooking.accounts.dto.LockedStaffAccount;
import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.notifications.Notifications;
import java.sql.SQLException;
import java.time.Clock;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.hibernate.exception.ConstraintViolationException;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Staff-account primitives for the {@code staff} module. Staff only: every query fixes the role to TEACHER or ADMIN,
 * so a customer id answers "not found" and no customer data can come out (FR-90). Authorization is the caller's
 * job (staff.StaffAccountService carries {@code @PreAuthorize}); this class also serves start-up code with no user.
 */
@Service
@Transactional(readOnly = true)
public class StaffAccountStore {

    private static final String EMAIL_CONSTRAINT = "uq_accounts_email";

    private static final String EMAIL_IN_USE = "This email address is already in use";

    private static final Logger log = LoggerFactory.getLogger(StaffAccountStore.class);

    private final AccountRepository accounts;
    private final StaffAccountMapper mapper;
    private final StaffInvitations invitations;
    private final Notifications notifications;
    private final AccountTokens tokens;
    private final Clock clock;

    StaffAccountStore(
            AccountRepository accounts,
            StaffAccountMapper mapper,
            StaffInvitations invitations,
            Notifications notifications,
            AccountTokens tokens,
            Clock clock) {
        this.accounts = accounts;
        this.mapper = mapper;
        this.invitations = invitations;
        this.notifications = notifications;
        this.tokens = tokens;
        this.clock = clock;
    }

    public PageResponse<StaffAccountView> list(int page, int size, StaffSort sort, @Nullable StaffStatus status) {
        var result = accounts.findAll(
                StaffSpecifications.staff(status == null ? null : status.toAccountStatus()),
                PageRequest.of(page, size, sort.sort()));
        return PageResponse.of(result, mapper::toView);
    }

    public StaffAccountView get(UUID id) {
        return mapper.toView(find(id));
    }

    /**
     * Locks every Active admin and the staff account itself (a customer id is "not found"), in the one lock order
     * (see {@link AccountRepository}). Two admins demoting or deactivating each other are serialised here, and the
     * second one sees what the first one left (RULE-20).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public LockedStaffAccount lockForChange(UUID id, UUID actorId) {
        var locked = accounts.lockAdminsAndStaff(id);
        var account = locked.stream()
                .filter(found -> id.equals(found.getId()))
                .findFirst()
                .orElseThrow(StaffAccountStore::notFound);
        var admins = locked.stream()
                .filter(StaffAccountStore::isActiveAdmin)
                .map(Account::getId)
                .toList();
        return new LockedStaffAccount(
                mapper.toView(account), admins.size() == 1 && admins.contains(id), admins.contains(actorId));
    }

    /**
     * Locks this one account until the transaction ends and says whether it is an Active admin now, so it can't be
     * demoted or deactivated while the caller's work is under way. Must be the transaction's first account lock.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean lockActiveAdmin(UUID id) {
        return accounts.findForUpdate(id)
                .filter(StaffAccountStore::isActiveAdmin)
                .isPresent();
    }

    /** The caller has locked the account and checked the rules. */
    @Transactional(propagation = Propagation.MANDATORY)
    public StaffAccountView changeRole(UUID id, StaffRole role) {
        var account = find(id);
        account.changeStaffRole(role.toRole());
        return mapper.toView(accounts.saveAndFlush(account));
    }

    /**
     * Erases the address and password, ends the sessions and every open link, and drops the emails still waiting
     * to be sent to the address (FR-77), so an old invitation or reset link does nothing and the address is free to
     * invite again. The caller has locked the account and checked the rules.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public StaffAccountView deactivate(UUID id) {
        var account = find(id);
        var email = Objects.requireNonNull(account.getEmail());
        account.deactivate(clock.instant());
        var view = mapper.toView(accounts.saveAndFlush(account));
        tokens.supersedeAllOpen(id);
        notifications.cancelPending(email);
        return view;
    }

    /** Creates an Invited staff account and queues its 72 h set-password email (FR-74, FR-76). */
    @Transactional
    public StaffAccountView invite(String name, String email, StaffRole role) {
        var normalized = Account.normalizeEmail(email);
        if (accounts.existsByEmail(normalized)) {
            throw emailInUse();
        }
        var account = save(Account.invitedStaff(name, normalized, role.toRole()));
        invitations.sendSetPasswordLink(account);
        return mapper.toView(account);
    }

    public boolean activeAdminExists() {
        return accounts.existsByRoleAndStatus(Role.ADMIN, AccountStatus.ACTIVE);
    }

    /**
     * Start-up invitation of the configured first admin (FR-73, ADR-004 §4): create an Invited admin, or reuse the
     * Invited admin that already has this address, and send a fresh 72 h link. An address that belongs to a
     * customer or to other staff is refused and nothing changes, so a configuration mistake can't escalate anyone.
     * Links sent at earlier starts to another address (APP_ADMIN_EMAIL since corrected) stop working (S-4).
     */
    @Transactional
    public FirstAdminResult inviteFirstAdmin(String name, String email) {
        var normalized = Account.normalizeEmail(email);
        var locked = accounts.lockForFirstAdmin(normalized, CurrentActor.SYSTEM);
        var existing = locked.stream()
                .filter(account -> normalized.equals(account.getEmail()))
                .findFirst();
        var earlierInvitations = locked.stream()
                .filter(account -> !normalized.equals(account.getEmail()))
                .toList();
        if (existing.isEmpty()) {
            withdrawFirstAdminLinks(earlierInvitations);
            var created = save(Account.invitedStaff(name, normalized, Role.ADMIN));
            invitations.sendSetPasswordLink(created);
            return FirstAdminResult.INVITED;
        }
        var account = existing.get();
        if (account.getRole() == Role.ADMIN && account.getStatus() == AccountStatus.INVITED) {
            withdrawFirstAdminLinks(earlierInvitations);
            invitations.sendSetPasswordLink(account);
            return FirstAdminResult.LINK_REISSUED;
        }
        return FirstAdminResult.REFUSED;
    }

    /** Only admins the system itself invited: an invitation sent by an admin is left alone. */
    private void withdrawFirstAdminLinks(List<Account> earlier) {
        for (var other : earlier) {
            if (invitations.withdrawSetPasswordLink(other)) {
                log.warn(
                        "first-admin: withdrew the set-password link of an earlier invited admin accountId={}",
                        other.getId());
            }
        }
    }

    /** Flushes at once so a duplicate address (two invitations racing) surfaces here as a 409, not at commit. */
    private Account save(Account account) {
        try {
            return accounts.saveAndFlush(account);
        } catch (DataIntegrityViolationException e) {
            if (isEmailConflict(e)) {
                throw emailInUse();
            }
            throw e;
        }
    }

    private static boolean isActiveAdmin(Account account) {
        return account.getRole() == Role.ADMIN && account.getStatus() == AccountStatus.ACTIVE;
    }

    private Account find(UUID id) {
        return accounts.findByIdAndRoleIn(id, StaffSpecifications.STAFF_ROLES).orElseThrow(StaffAccountStore::notFound);
    }

    private static NotFoundException notFound() {
        return new NotFoundException("This staff account doesn’t exist.");
    }

    static ConflictException emailInUse() {
        return new ConflictException("email-in-use", EMAIL_IN_USE);
    }

    /**
     * True if the exception is the unique-email violation, which a race between two inserts causes. Read from the
     * driver's own messages too: for an insert sent as a batch, Hibernate reports no constraint name. The message
     * names the constraint only, never the address (logServerErrorDetail is off), and it is not logged here.
     */
    static boolean isEmailConflict(DataIntegrityViolationException e) {
        for (Throwable cause = e.getCause(); cause != null; cause = cause.getCause()) {
            if (cause instanceof ConstraintViolationException violation
                    && EMAIL_CONSTRAINT.equals(violation.getConstraintName())) {
                return true;
            }
            if (cause instanceof SQLException sql && namesEmailConstraint(sql)) {
                return true;
            }
        }
        return false;
    }

    private static boolean namesEmailConstraint(SQLException first) {
        for (SQLException sql = first; sql != null; sql = sql.getNextException()) {
            var message = sql.getMessage();
            if (message != null && message.contains("\"" + EMAIL_CONSTRAINT + "\"")) {
                return true;
            }
        }
        return false;
    }
}
