/**
 * Staff accounts for admins: list, invite, read (and in 0b role change and deactivation), plus the first-admin
 * invitation at start-up (FR-73, FR-74). The pack's {@code user-admin} module, adapted (ADR-004 §2).
 */
@ApplicationModule(displayName = "staff")
@NullMarked
package com.example.studiobooking.staff;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
