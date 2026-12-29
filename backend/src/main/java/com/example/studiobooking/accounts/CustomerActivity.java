package com.example.studiobooking.accounts;

import java.time.Instant;
import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** What the {@code booking} module may do to a customer's account. */
@Service
public class CustomerActivity {

    private final AccountRepository accounts;
    private final AccountActivity activity;

    CustomerActivity(AccountRepository accounts, AccountActivity activity) {
        this.accounts = accounts;
        this.activity = activity;
    }

    /**
     * Records that a booking is being made for this account and locks the row until the transaction ends. Empty, with
     * nothing written, when there is no Active customer with this id: the caller then books nothing (FR-30). Call it
     * before the insert, after any class lock (ADR-001 §2).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<CustomerContact> recordBooking(UUID customerId, Instant now) {
        if (!activity.booking(customerId, now)) {
            return Optional.empty();
        }
        return accounts.findContact(customerId);
    }

    /**
     * Locks this account until the transaction ends, so that a closure can't run beside what is stored for it. False
     * when there is no Active customer with this id. Call it after any class lock (ADR-001 §2).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean lockActiveCustomer(UUID customerId) {
        return accounts.lockActiveCustomer(customerId).isPresent();
    }

    /**
     * Locks the Active customers among these accounts until the transaction ends, one after another in id order: the
     * order every command that needs several of them must use (ADR-001 §2). Call it after any class lock.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void lockActiveCustomers(Collection<UUID> customerIds) {
        accounts.lockActiveCustomers(customerIds);
    }

    /**
     * The contact details of these customers, for a roster (FR-90) or an email about their booking. An id with no
     * customer account is left out. The caller says who may see them.
     */
    @Transactional(readOnly = true)
    public Map<UUID, CustomerContact> contacts(Collection<UUID> customerIds) {
        if (customerIds.isEmpty()) {
            return Map.of();
        }
        return accounts.findContacts(customerIds).stream()
                .collect(Collectors.toMap(CustomerContact::id, Function.identity()));
    }
}
