package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.AddressClaims;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.classes.TeachingSchedule;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.common.web.PageResponse;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Staff administration. Admin only: enforced per URL in SecurityConfig and again here (defence in depth, FR-81).
 * The queries behind it are fixed to staff roles, so no customer data can come out (FR-90).
 */
@Service
@PreAuthorize("hasRole('ADMIN')")
public class StaffAccountService {

    private final StaffAccountStore store;

    private final TeachingSchedule teaching;

    private final AddressClaims addresses;

    StaffAccountService(StaffAccountStore store, TeachingSchedule teaching, AddressClaims addresses) {
        this.addresses = addresses;
        this.store = store;
        this.teaching = teaching;
    }

    public PageResponse<StaffAccountView> list(int page, int size, StaffSort sort, @Nullable StaffStatus status) {
        return store.list(page, size, sort, status);
    }

    public StaffAccountView get(UUID id) {
        return store.get(id);
    }

    /**
     * The caller's own row is locked first and checked again: an admin who was demoted or deactivated while the
     * request was under way invites nobody, and can't be until the invitation is stored. Run through
     * {@link AddressClaims#write}, which opens the transaction: a race for the address runs the whole command again.
     */
    public StaffAccountView invite(InviteStaffRequest request) {
        return addresses.write(() -> {
            var actor = CurrentActor.id();
            requireStillAdmin(store.lockActiveAdmin(actor));
            var invited = store.invite(request.name(), request.email(), request.role());
            SecurityLog.changed("staff-invited", actor, invited.id());
            return invited;
        });
    }

    /**
     * Gives an Active member the other staff role; it applies from their next request (FR-79). Refused if the studio
     * would have no Active admin (FR-80), for an Invited or Deactivated account, and with 412 if the account changed
     * since the caller read it.
     */
    @Transactional
    public StaffAccountView changeRole(UUID id, long expectedVersion, StaffRole role) {
        var actor = CurrentActor.id();
        var locked = store.lockForChange(id, actor);
        // First of all: a caller who has lost the role learns nothing else about the account or the studio.
        requireStillAdmin(locked.actorIsActiveAdmin());
        var target = locked.account();
        if (target.version() != expectedVersion) {
            throw new PreconditionFailedException();
        }
        if (target.role() == role) {
            return target;
        }
        // Roles are for people who have joined: an invitation can only be withdrawn (SCR-15).
        if (target.status() != StaffStatus.ACTIVE) {
            throw new BusinessRuleException(
                    "role-change-not-allowed", "You can only change the role of an active staff member.");
        }
        if (locked.onlyActiveAdmin()) {
            throw new BusinessRuleException(
                    "last-admin",
                    id.equals(actor)
                            ? "You’re the only admin. Make someone else an admin first."
                            : "This is the only admin. Make someone else an admin first.");
        }
        var changed = store.changeRole(id, role);
        SecurityLog.changed("staff-role-changed", actor, id);
        return changed;
    }

    /**
     * Permanent (FR-77, FR-78). Refused for the caller's own account, the only Active admin and anyone who teaches a
     * class that has not started. A deactivated account is answered unchanged.
     */
    @Transactional
    public StaffAccountView deactivate(UUID id) {
        var actor = CurrentActor.id();
        var locked = store.lockForChange(id, actor);
        // First of all: a caller who has lost the role learns nothing else about the account or the studio.
        requireStillAdmin(locked.actorIsActiveAdmin());
        var target = locked.account();
        if (target.status() == StaffStatus.DEACTIVATED) {
            return target;
        }
        if (id.equals(actor)) {
            throw new BusinessRuleException(
                    "self-deactivation",
                    locked.onlyActiveAdmin()
                            ? "You can’t deactivate yourself while you’re the only admin."
                            : "You can’t deactivate your own account.");
        }
        if (locked.onlyActiveAdmin()) {
            throw new BusinessRuleException("last-admin", "This is the only admin. Make someone else an admin first.");
        }
        var upcoming = teaching.countUpcomingScheduled(id);
        if (upcoming > 0) {
            throw new TeachesUpcomingClassesException(target.name(), upcoming);
        }
        var deactivated = store.deactivate(id);
        SecurityLog.changed("staff-deactivated", actor, id);
        return deactivated;
    }

    /** The role check ran before the rows were locked: someone may have demoted the caller in between. */
    private static void requireStillAdmin(boolean stillAdmin) {
        if (!stillAdmin) {
            throw new AccessDeniedException("The caller is no longer an admin");
        }
    }
}
