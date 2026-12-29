package com.example.studiobooking.accounts;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the {@code privacy} module may do to a customer's account: read it for the data download, and close it
 * (ADR-006). The caller says whose account it is. A staff id matches nothing here.
 */
@Service
public class CustomerAccounts {

    /** The account being closed, as locked. Not for logs: it names the person. */
    public record Closing(UUID id, String name, String email, int sessionEpoch) {

        @Override
        public String toString() {
            return "Closing[id=" + id + "]";
        }
    }

    /** Everything the account holds about its owner, secrets aside (the privacy notice's data map). */
    public record Details(
            UUID id,
            String name,
            String email,
            @Nullable String phone,
            AccountStatus status,
            Instant signedUpAt,
            @Nullable Instant adultConfirmedAt,
            @Nullable Instant emailConfirmedAt,
            @Nullable Instant lastSignInAt,
            @Nullable Instant deletionDueAt) {

        @Override
        public String toString() {
            return "Details[id=" + id + "]";
        }
    }

    private final JdbcClient jdbc;

    CustomerAccounts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Locks the customer's row until the transaction ends. It waits for a booking or a change being made for this
     * account, and whatever asks for the row afterwards finds it gone. Call it after any class lock (ADR-001 §2).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Optional<Closing> lockForClosure(UUID customerId) {
        return jdbc.sql("""
                        select name, email, session_epoch from accounts
                        where id = :id and role = 'CUSTOMER' for update""")
                .param("id", customerId)
                .query((row, index) -> new Closing(
                        customerId, row.getString("name"), row.getString("email"), row.getInt("session_epoch")))
                .optional();
    }

    /**
     * Deletes the account row, its link tokens with it, and takes the id out of the "who did it" columns of this
     * module's other rows (a link asked for while signed in, for example). Only after {@link #lockForClosure}.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void delete(UUID customerId) {
        jdbc.sql("delete from accounts where id = :id and role = 'CUSTOMER'")
                .param("id", customerId)
                .update();
        for (var table : new String[] {"accounts", "account_tokens"}) {
            jdbc.sql("update " + table + " set created_by = nullif(created_by, :id), "
                            + "updated_by = nullif(updated_by, :id) where created_by = :id or updated_by = :id")
                    .param("id", customerId)
                    .update();
        }
    }

    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public Optional<Details> details(UUID customerId) {
        return jdbc.sql("""
                        select name, email, phone, status, created_at, adult_confirmed_at, email_confirmed_at,
                               last_sign_in_at, deletion_due_at
                        from accounts where id = :id and role = 'CUSTOMER'""")
                .param("id", customerId)
                .query((row, index) -> new Details(
                        customerId,
                        row.getString("name"),
                        row.getString("email"),
                        row.getString("phone"),
                        AccountStatus.valueOf(row.getString("status")),
                        row.getObject("created_at", OffsetDateTime.class).toInstant(),
                        instant(row.getObject("adult_confirmed_at", OffsetDateTime.class)),
                        instant(row.getObject("email_confirmed_at", OffsetDateTime.class)),
                        instant(row.getObject("last_sign_in_at", OffsetDateTime.class)),
                        instant(row.getObject("deletion_due_at", OffsetDateTime.class))))
                .optional();
    }

    private static @Nullable Instant instant(@Nullable OffsetDateTime time) {
        return time == null ? null : time.toInstant();
    }
}
