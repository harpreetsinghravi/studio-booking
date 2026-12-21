package com.example.studiobooking.users;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.Locale;
import org.jspecify.annotations.Nullable;
import org.springframework.data.jpa.domain.Specification;

/** Allow-listed filters for the user list. Search uses lower(...) LIKE, backed by pg_trgm indexes. */
final class UserSpecifications {

    private UserSpecifications() {}

    static Specification<User> matching(@Nullable String q, @Nullable Role role, @Nullable UserStatus status) {
        return (root, query, cb) -> {
            var predicates = new ArrayList<Predicate>();
            if (q != null && !q.isBlank()) {
                var pattern = "%" + escapeLike(q.strip().toLowerCase(Locale.ROOT)) + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("displayName")), pattern, '\\'),
                        cb.like(root.get("email"), pattern, '\\')));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            if (role != null) {
                // EXISTS keeps one row per user (a join would duplicate rows and break paging).
                var sub = query.subquery(Integer.class);
                var subUser = sub.from(User.class);
                var subRole = subUser.join("roles");
                sub.select(cb.literal(1)).where(cb.equal(subUser, root), cb.equal(subRole, role));
                predicates.add(cb.exists(sub));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }

    static String escapeLike(String value) {
        return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
