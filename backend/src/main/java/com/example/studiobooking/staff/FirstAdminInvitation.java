package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.FirstAdminResult;
import com.example.studiobooking.accounts.StaffAccountStore;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Invites the configured first admin at start-up while no Active admin exists (FR-73, ADR-004 §4). It sets no
 * password: the owner receives a 72 h set-password link by email. The address comes from {@code APP_ADMIN_EMAIL}; an
 * address that belongs to a customer or to other staff is refused with an ERROR log and no personal data (S-4).
 */
@Component
class FirstAdminInvitation {

    static final String FIRST_ADMIN_NAME = "Studio owner";

    private static final Logger log = LoggerFactory.getLogger(FirstAdminInvitation.class);

    @ConfigurationProperties("app.bootstrap")
    record Properties(@Nullable String adminEmail) {}

    private final Properties properties;
    private final StaffAccountStore store;

    FirstAdminInvitation(Properties properties, StaffAccountStore store) {
        this.properties = properties;
        this.store = store;
    }

    @EventListener(ApplicationReadyEvent.class)
    void onApplicationReady() {
        run();
    }

    /** Package-private so tests can run it again, as a restart would. */
    void run() {
        if (store.activeAdminExists()) {
            return;
        }
        var email = properties.adminEmail();
        if (email == null || email.isBlank()) {
            log.error("first-admin: no Active admin exists and APP_ADMIN_EMAIL is not set");
            return;
        }
        var result = store.inviteFirstAdmin(FIRST_ADMIN_NAME, email);
        if (result == FirstAdminResult.REFUSED) {
            log.error(
                    "first-admin: APP_ADMIN_EMAIL belongs to an account that is not an Invited admin; nothing changed");
        } else {
            log.info("first-admin: {}", result);
        }
    }
}
