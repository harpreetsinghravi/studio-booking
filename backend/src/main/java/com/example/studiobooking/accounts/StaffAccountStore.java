package com.example.studiobooking.accounts;

import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.web.PageResponse;
import java.util.UUID;
import org.hibernate.exception.ConstraintViolationException;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Staff-account primitives for the {@code staff} module. Staff only: every query fixes the role to TEACHER or ADMIN,
 * so a customer id answers "not found" and no customer data can come out (FR-90). Authorization is the caller's
 * job (staff.StaffAccountService carries {@code @PreAuthorize}); this class also serves start-up code with no user.
 */
@Service
@Transactional(readOnly = true)
public class StaffAccountStore {

    private static final String EMAIL_IN_USE = "This email address is already in use";

    private static final Logger log = LoggerFactory.getLogger(StaffAccountStore.class);

    private final AccountRepository accounts;
    private final StaffAccountMapper mapper;
    private final StaffInvitations invitations;

    StaffAccountStore(AccountRepository accounts, StaffAccountMapper mapper, StaffInvitations invitations) {
        this.accounts = accounts;
        this.mapper = mapper;
        this.invitations = invitations;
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
        var existing = accounts.findByEmail(normalized);
        if (existing.isEmpty()) {
            withdrawOtherFirstAdminLinks(normalized);
            var created = save(Account.invitedStaff(name, normalized, Role.ADMIN));
            invitations.sendSetPasswordLink(created);
            return FirstAdminResult.INVITED;
        }
        var account = existing.get();
        if (account.getRole() == Role.ADMIN && account.getStatus() == AccountStatus.INVITED) {
            withdrawOtherFirstAdminLinks(normalized);
            invitations.sendSetPasswordLink(account);
            return FirstAdminResult.LINK_REISSUED;
        }
        return FirstAdminResult.REFUSED;
    }

    /** Only admins the system itself invited: an invitation sent by an admin is left alone. */
    private void withdrawOtherFirstAdminLinks(String email) {
        for (var other :
                accounts.findByRoleAndStatusAndCreatedBy(Role.ADMIN, AccountStatus.INVITED, CurrentActor.SYSTEM)) {
            if (!email.equals(other.getEmail()) && invitations.withdrawSetPasswordLink(other)) {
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

    private Account find(UUID id) {
        return accounts.findByIdAndRoleIn(id, StaffSpecifications.STAFF_ROLES)
                .orElseThrow(() -> new NotFoundException("This staff account doesn't exist."));
    }

    static ConflictException emailInUse() {
        return new ConflictException("email-in-use", EMAIL_IN_USE);
    }

    /** True if the exception is the unique-email violation, which a race between two invitations can cause. */
    static boolean isEmailConflict(DataIntegrityViolationException e) {
        return e.getCause() instanceof ConstraintViolationException violation
                && "uq_accounts_email".equals(violation.getConstraintName());
    }
}
