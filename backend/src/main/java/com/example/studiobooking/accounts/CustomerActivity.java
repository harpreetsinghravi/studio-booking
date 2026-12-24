package com.example.studiobooking.accounts;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** What the {@code booking} module may do to a customer's account. */
@Service
public class CustomerActivity {

    private final AccountRepository accounts;

    CustomerActivity(AccountRepository accounts) {
        this.accounts = accounts;
    }

    /**
     * Records that a booking is being made for this account and locks the row until the transaction ends. Empty, with
     * nothing written, when there is no Active customer with this id: the caller then books nothing (FR-30). Call it
     * before the insert, after any class lock (ADR-001 §2).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<CustomerContact> recordBooking(UUID customerId, Instant now) {
        if (accounts.recordBooking(customerId, now) == 0) {
            return Optional.empty();
        }
        return accounts.findContact(customerId);
    }
}
