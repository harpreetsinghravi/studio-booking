/**
 * Seats taken in classes (architecture §3): a customer books a seat or joins a waitlist, sees and ends
 * their own; a freed seat goes to the longest waiting; staff read a class's roster and waitlist, mark who came, and book and cancel for a
 * customer. It is the
 * {@code classes} module's {@code ClassSeatHooks} and takes the class lock first in every seat change (ADR-001).
 */
@ApplicationModule(displayName = "booking")
@NullMarked
package com.example.studiobooking.booking;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
