/**
 * Shared kernel: errors, web helpers, persistence base types and the security principal. OPEN module: every
 * other module may use its sub-packages. It must never depend on a feature module (ArchitectureTest).
 */
@ApplicationModule(type = ApplicationModule.Type.OPEN)
@NullMarked
package com.example.studiobooking.common;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
