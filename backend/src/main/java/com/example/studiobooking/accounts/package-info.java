/**
 * Identity: customers and staff in one table, link tokens, password policy and credential checks (ADR-004).
 * Public API: the root package (credential checks, staff primitives) and the {@code dto} named interface.
 */
@ApplicationModule(displayName = "accounts")
@NullMarked
package com.example.studiobooking.accounts;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
