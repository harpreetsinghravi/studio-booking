package com.example.studiobooking.accounts;

import java.util.UUID;

/** An unfinished sign-up gave way to an invitation (ADR-004 §9). Published inside the transaction. */
public record UnconfirmedAccountRemoved(UUID accountId) {}
