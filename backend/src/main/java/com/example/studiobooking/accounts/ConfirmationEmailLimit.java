package com.example.studiobooking.accounts;

/**
 * Port: the hourly limit on confirmation emails per address (NFR-12, ADR-007). Only this module knows whether an
 * address is one to send to, and only {@code auth} holds the counters, which implements it.
 */
public interface ConfirmationEmailLimit {

    /**
     * Takes one of the address's places for this hour; false means send and store nothing. Call it inside the
     * transaction that queues the email: a rollback gives the place back.
     */
    boolean takePlace(String email);

    /**
     * The same limits for the emails that confirm a change of address, in counts of their own, so that asking for a
     * change can never block a sign-up (ADR-007).
     */
    boolean takeChangePlace(String email);
}
