package com.example.studiobooking.accounts;

import java.util.Set;

/** One role per account (ASSUMPTION-04). Staff roles also carry the STAFF authority (ADR-004 §6). */
public enum Role {
    CUSTOMER,
    TEACHER,
    ADMIN;

    public boolean isStaff() {
        return this != CUSTOMER;
    }

    /** Authority names without the ROLE_ prefix. TEACHER: TEACHER, STAFF. ADMIN: ADMIN, STAFF. */
    public Set<String> authorityNames() {
        return switch (this) {
            case CUSTOMER -> Set.of("CUSTOMER");
            case TEACHER -> Set.of("TEACHER", "STAFF");
            case ADMIN -> Set.of("ADMIN", "STAFF");
        };
    }
}
