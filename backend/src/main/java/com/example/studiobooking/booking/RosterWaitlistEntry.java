package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerContact;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Contract schema RosterWaitlistEntry. {@code customer} is null once anonymised. */
public record RosterWaitlistEntry(
        UUID entryId, int position, @Nullable CustomerContact customer, Instant joinedAt, WaitlistSource source) {}
