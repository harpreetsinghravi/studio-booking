package com.example.studiobooking.support;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Test fixture: writes accounts and reads their state with plain SQL, bypassing the application's own rules (the
 * entity is package-private). Fictional data on reserved example.com only.
 */
@Component
@Transactional // the pool runs with auto-commit off: statements outside a transaction are never committed
public class TestAccounts {

    public static final String PASSWORD = "terracotta glaze kiln 22";

    private final JdbcClient jdbc;
    private final PasswordEncoder encoder;

    TestAccounts(JdbcClient jdbc, PasswordEncoder encoder) {
        this.jdbc = jdbc;
        this.encoder = encoder;
    }

    public static String uniqueEmail(String prefix) {
        return prefix + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    /** Empties accounts (tokens go with them) and the outbox: for tests that depend on "no admin exists yet". */
    public void reset() {
        jdbc.sql("truncate accounts, email_outbox cascade").update();
    }

    public UUID active(String email, String name, Role role) {
        return insert(email, name, role, AccountStatus.ACTIVE, encoder.encode(PASSWORD));
    }

    public UUID invited(String email, String name, Role role) {
        return insert(email, name, role, AccountStatus.INVITED, null);
    }

    /** Active with {@link #PASSWORD}, or an unfinished sign-up, which has no password. */
    public UUID customer(String email, String name, boolean confirmed) {
        var id = UUID.randomUUID();
        var now = OffsetDateTime.ofInstant(Instant.now(), ZoneOffset.UTC);
        jdbc.sql("""
                        insert into accounts (id, role, status, name, email, password_hash, adult_confirmed_at,
                                              email_confirmed_at)
                        values (:id, 'CUSTOMER', :status, :name, :email, :hash, :now, :confirmed)""")
                .param("id", id)
                .param("status", confirmed ? "ACTIVE" : "UNCONFIRMED")
                .param("name", name)
                .param("email", email.toLowerCase(java.util.Locale.ROOT))
                .param("hash", confirmed ? encoder.encode(PASSWORD) : null)
                .param("now", now)
                .param("confirmed", confirmed ? now : null)
                .update();
        return id;
    }

    private UUID insert(String email, String name, Role role, AccountStatus status, String hash) {
        var id = UUID.randomUUID();
        jdbc.sql("""
                        insert into accounts (id, role, status, name, email, password_hash)
                        values (:id, :role, :status, :name, :email, :hash)""")
                .param("id", id)
                .param("role", role.name())
                .param("status", status.name())
                .param("name", name)
                .param("email", email.toLowerCase(java.util.Locale.ROOT))
                .param("hash", hash)
                .update();
        return id;
    }

    public void setStatus(UUID id, AccountStatus status) {
        if (status == AccountStatus.DEACTIVATED) {
            jdbc.sql("""
                            update accounts set status = 'DEACTIVATED', email = null, password_hash = null,
                                   deactivated_at = now() where id = :id""").param("id", id).update();
        } else {
            jdbc.sql("update accounts set status = :status where id = :id")
                    .param("status", status.name())
                    .param("id", id)
                    .update();
        }
    }

    public void setRole(UUID id, Role role) {
        jdbc.sql("update accounts set role = :role where id = :id")
                .param("role", role.name())
                .param("id", id)
                .update();
    }

    public void bumpEpoch(UUID id) {
        jdbc.sql("update accounts set session_epoch = session_epoch + 1 where id = :id")
                .param("id", id)
                .update();
    }

    public long count() {
        return jdbc.sql("select count(*) from accounts").query(Long.class).single();
    }

    public long countByEmail(String email) {
        return jdbc.sql("select count(*) from accounts where email = :email")
                .param("email", email.toLowerCase(java.util.Locale.ROOT))
                .query(Long.class)
                .single();
    }

    public String statusOf(UUID id) {
        return jdbc.sql("select status from accounts where id = :id")
                .param("id", id)
                .query(String.class)
                .single();
    }
}
