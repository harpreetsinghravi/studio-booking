package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.AddressClaims;
import com.example.studiobooking.accounts.FirstAdminResult;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.common.validation.NewEmail;
import jakarta.validation.Validator;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.event.EventListener;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.stereotype.Component;

/**
 * Invites the configured first admin at start-up while no Active admin exists (FR-73, ADR-004 §4). It sets no
 * password: the owner receives a 72 h set-password link by email. The address comes from {@code APP_ADMIN_EMAIL}; an
 * address that belongs to a customer or to other staff, or that fails the rules for a stored address, is refused with
 * an ERROR log and no personal data (S-4).
 */
@Component
class FirstAdminInvitation {

    static final String FIRST_ADMIN_NAME = "Studio owner";

    private static final Logger log = LoggerFactory.getLogger(FirstAdminInvitation.class);

    @ConfigurationProperties("app.bootstrap")
    record Properties(@Nullable String adminEmail) {}

    /** The field rules of a stored address (FR-73): the same as for an invitation. */
    private record Address(@NewEmail @Size(max = 254) String value) {}

    private final Properties properties;
    private final StaffAccountStore store;
    private final Validator validator;
    private final AddressClaims addresses;

    FirstAdminInvitation(Properties properties, StaffAccountStore store, AddressClaims addresses, Validator validator) {
        this.addresses = addresses;
        this.properties = properties;
        this.store = store;
        this.validator = validator;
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
        if (!validator.validate(new Address(email.strip())).isEmpty()) {
            log.error("first-admin: APP_ADMIN_EMAIL is not an address that can be stored; nobody was invited");
            return;
        }
        FirstAdminResult result;
        try {
            result = addresses.write(() -> store.inviteFirstAdmin(FIRST_ADMIN_NAME, email.strip()));
        } catch (PessimisticLockingFailureException e) {
            log.error("first-admin: the address could not be taken just now; the next start tries again");
            return;
        }
        if (result == FirstAdminResult.REFUSED) {
            log.error(
                    "first-admin: APP_ADMIN_EMAIL belongs to an account that is not an Invited admin; nothing changed");
        } else {
            log.info("first-admin: {}", result);
        }
    }
}
