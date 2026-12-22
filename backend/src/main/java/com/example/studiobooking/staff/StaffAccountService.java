package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.LockedStaffAccount;
import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.classes.TeachingSchedule;
import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.security.CurrentActor;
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

    StaffAccountService(StaffAccountStore store, TeachingSchedule teaching) {
        this.store = store;
        this.teaching = teaching;
    }

    public PageResponse<StaffAccountView> list(int page, int size, StaffSort sort, @Nullable StaffStatus status) {
        return store.list(page, size, sort, status);
    }

    public StaffAccountView get(UUID id) {
        return store.get(id);
    }

    public StaffAccountView invite(InviteStaffRequest request) {
        return store.invite(request.name(), request.email(), request.role());
    }

    /**
     * Gives the member the other staff role; it applies from their next request (FR-79). Refused if the studio would
     * have no Active admin (FR-80), and with 412 if the account changed since the caller read it.
     */
    @Transactional
    public StaffAccountView changeRole(UUID id, long expectedVersion, StaffRole role) {
        var actor = CurrentActor.id();
        var locked = store.lockForChange(id, actor);
        var target = locked.account();
        if (target.version() != expectedVersion) {
            throw new PreconditionFailedException();
        }
        if (target.role() == role) {
            return target;
        }
        if (locked.onlyActiveAdmin()) {
            throw new BusinessRuleException(
                    "last-admin",
                    id.equals(actor)
                            ? "You're the only admin. Make someone else an admin first."
                            : "This is the only admin. Make someone else an admin first.");
        }
        requireStillAdmin(locked);
        return store.changeRole(id, role);
    }

    /**
     * Permanent (FR-77, FR-78). Refused for the caller's own account, the only Active admin and anyone who teaches a
     * class that has not started. A deactivated account is answered unchanged.
     */
    @Transactional
    public StaffAccountView deactivate(UUID id) {
        var actor = CurrentActor.id();
        var locked = store.lockForChange(id, actor);
        var target = locked.account();
        if (target.status() == StaffStatus.DEACTIVATED) {
            return target;
        }
        if (id.equals(actor)) {
            throw new BusinessRuleException(
                    "self-deactivation",
                    locked.onlyActiveAdmin()
                            ? "You can't deactivate yourself while you're the only admin."
                            : "You can't deactivate your own account.");
        }
        if (locked.onlyActiveAdmin()) {
            throw new BusinessRuleException("last-admin", "This is the only admin. Make someone else an admin first.");
        }
        requireStillAdmin(locked);
        var upcoming = teaching.countUpcomingScheduled(id);
        if (upcoming > 0) {
            throw new TeachesUpcomingClassesException(target.name(), upcoming);
        }
        return store.deactivate(id);
    }

    /** The role check ran before the rows were locked: someone may have demoted the caller in between. */
    private static void requireStillAdmin(LockedStaffAccount locked) {
        if (!locked.actorIsActiveAdmin()) {
            throw new AccessDeniedException("The caller is no longer an admin");
        }
    }
}
