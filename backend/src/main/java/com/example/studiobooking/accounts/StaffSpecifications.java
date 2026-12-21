package com.example.studiobooking.accounts;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.springframework.data.jpa.domain.Specification;

/** The staff list is fixed to staff roles in the query itself, never by a client filter (FR-90, ADR-004). */
final class StaffSpecifications {

    static final List<Role> STAFF_ROLES = List.of(Role.TEACHER, Role.ADMIN);

    private StaffSpecifications() {}

    static Specification<Account> staff(@Nullable AccountStatus status) {
        return (root, query, cb) -> {
            var predicates = new ArrayList<Predicate>();
            predicates.add(root.get("role").in(STAFF_ROLES));
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }
}
