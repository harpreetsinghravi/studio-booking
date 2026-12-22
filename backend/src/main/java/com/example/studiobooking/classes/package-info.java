/**
 * Classes and the schedule (architecture §3). In 0b it holds only {@link
 * com.example.studiobooking.classes.TeachingSchedule}, which staff deactivation asks (FR-78); increment 1a adds the
 * rest.
 */
@ApplicationModule(displayName = "classes")
@NullMarked
package com.example.studiobooking.classes;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
