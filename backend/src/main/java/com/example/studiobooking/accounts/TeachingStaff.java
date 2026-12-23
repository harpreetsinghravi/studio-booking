package com.example.studiobooking.accounts;

import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.TeacherAssignment;
import com.example.studiobooking.accounts.dto.TeacherView;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the {@code classes} module may know about staff: who can teach, their names, and a lock that holds while a
 * class is given to one of them. Staff rows only, so no customer data can come out (FR-90).
 */
@Service
@Transactional(readOnly = true)
public class TeachingStaff {

    private final AccountRepository accounts;

    TeachingStaff(AccountRepository accounts) {
        this.accounts = accounts;
    }

    /** Active staff ordered by name, at most 100 (contract TeacherList). */
    public List<TeacherView> active() {
        return accounts
                .findTop100ByRoleInAndStatusOrderByNameAscIdAsc(StaffSpecifications.STAFF_ROLES, AccountStatus.ACTIVE)
                .stream()
                .map(account ->
                        new TeacherView(account.requireId(), account.getName(), StaffRole.of(account.getRole())))
                .toList();
    }

    /** Names by id, deactivated staff included: past classes keep showing who taught them (FR-77). */
    public Map<UUID, String> names(Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        return accounts.findByIdInAndRoleIn(ids, StaffSpecifications.STAFF_ROLES).stream()
                .collect(Collectors.toMap(Account::requireId, Account::getName));
    }

    /**
     * Locks the caller's row until the transaction ends and says whether they are still Active staff: for a change
     * that gives no class to anyone.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean lockCaller(UUID callerId) {
        return accounts.lockStaff(List.of(callerId)).stream()
                .anyMatch(account -> account.getStatus() == AccountStatus.ACTIVE);
    }

    /**
     * Locks the caller's and the teacher's rows (one statement, id order: see {@link AccountRepository}) until the
     * transaction ends, so neither can be deactivated while the class is being stored (FR-78). Whoever waited for a
     * deactivation sees the deactivated row here.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public TeacherAssignment lockForAssignment(UUID teacherId, UUID callerId) {
        var ids = Stream.of(teacherId, callerId).distinct().toList();
        var active = accounts.lockStaff(ids).stream()
                .filter(account -> account.getStatus() == AccountStatus.ACTIVE)
                .collect(Collectors.toMap(Account::requireId, Account::getName));
        return new TeacherAssignment(active.containsKey(callerId), active.get(teacherId));
    }
}
