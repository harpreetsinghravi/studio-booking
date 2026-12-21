/**
 * Transactional email outbox and sender (ADR-005). Other modules call {@link
 * com.example.studiobooking.notifications.Notifications#enqueue}; nothing else is public.
 */
@ApplicationModule(displayName = "notifications")
@NullMarked
package com.example.studiobooking.notifications;

import org.jspecify.annotations.NullMarked;
import org.springframework.modulith.ApplicationModule;
