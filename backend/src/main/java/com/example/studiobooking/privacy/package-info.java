/**
 * The customer's rights over their data: download and account closure, with the closure log that survives a restore
 * (ADR-006). It works through the public API of accounts, booking and notifications and owns account_closures only.
 */
@ApplicationModule(displayName = "privacy")
@NullMarked
package com.example.studiobooking.privacy;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
