/**
 * Seats taken in classes (architecture §3): a customer books a seat and reads their own state for a class. It is the
 * {@code classes} module's {@code ClassSeatHooks} and takes the class lock first in every seat change (ADR-001).
 */
@ApplicationModule(displayName = "booking")
@NullMarked
package com.example.studiobooking.booking;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
