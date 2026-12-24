package com.example.studiobooking.database;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

/** The rules the database enforces by itself, so a code bug can't break them (ADR-004, data-model.md). */
@IntegrationTest
class AccountsSchemaIT {

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    TestAccounts accounts;

    @BeforeEach
    void setUp() {
        accounts.reset();
    }

    private void execute(String sql, Object... params) {
        tx.executeWithoutResult(status -> {
            var spec = jdbc.sql(sql);
            for (int i = 0; i < params.length; i++) {
                spec = spec.param(params[i]);
            }
            spec.update();
        });
    }

    private void assertRefused(String constraint, String sql, Object... params) {
        assertThatThrownBy(() -> execute(sql, params)).hasMessageContaining(constraint);
    }

    private static final String INSERT =
            "insert into accounts (id, role, status, name, email, password_hash%s) values (?, ?, ?, ?, ?, ?%s)";

    private void insert(String role, String status, String name, String email, String hash) {
        execute(INSERT.formatted("", ""), UUID.randomUUID(), role, status, name, email, hash);
    }

    @Test
    @DisplayName("NFR-14 the three job rows exist from the start (ADR-002)")
    void should_seedTheJobRows() {
        var names = jdbc.sql("select job_name from job_runs order by job_name")
                .query(String.class)
                .list();

        assertThat(names).isEqualTo(List.of("daily-run", "email-sender", "waitlist-closure"));
    }

    @Test
    @DisplayName("FR-11 FR-76 one email per person across customers and staff, stored lower-case")
    void should_keepEmailsUniqueAndLowerCase() {
        insert("TEACHER", "ACTIVE", "Mira Chen", "mira@example.com", "{bcrypt}x");

        assertRefused(
                "uq_accounts_email",
                INSERT.formatted("", ""),
                UUID.randomUUID(),
                "TEACHER",
                "ACTIVE",
                "Other",
                "mira@example.com",
                "{bcrypt}x");
        assertRefused(
                "ck_accounts_email_lower",
                INSERT.formatted("", ""),
                UUID.randomUUID(),
                "TEACHER",
                "ACTIVE",
                "Other",
                "Mira2@example.com",
                "{bcrypt}x");
    }

    @Test
    @DisplayName("ADR-004 status values depend on the role: staff are never Unconfirmed, customers never Invited")
    void should_checkStatusAgainstRole() {
        assertRefused(
                "ck_accounts_status",
                INSERT.formatted("", ""),
                UUID.randomUUID(),
                "TEACHER",
                "UNCONFIRMED",
                "Mira",
                "m1@example.com",
                null);
        assertRefused(
                "ck_accounts_status",
                INSERT.formatted(", adult_confirmed_at", ", now()"),
                UUID.randomUUID(),
                "CUSTOMER",
                "INVITED",
                "Ana",
                "a1@example.com",
                null);
        assertRefused(
                "ck_accounts_role",
                INSERT.formatted("", ""),
                UUID.randomUUID(),
                "OWNER",
                "ACTIVE",
                "Ana",
                "a2@example.com",
                "{bcrypt}x");
    }

    @Test
    @DisplayName(
            "FR-77 a password hash is absent only while Invited or Deactivated; a deactivated account has no email")
    void should_checkPasswordAndEmailPresence() {
        assertRefused(
                "ck_accounts_password_presence",
                INSERT.formatted("", ""),
                UUID.randomUUID(),
                "TEACHER",
                "ACTIVE",
                "Mira",
                "m2@example.com",
                null);
        insert("TEACHER", "INVITED", "Jo Park", "jo@example.com", null);
        assertRefused(
                "ck_accounts_email_presence",
                INSERT.formatted(", deactivated_at", ", now()"),
                UUID.randomUUID(),
                "TEACHER",
                "DEACTIVATED",
                "Sam",
                "sam@example.com",
                null);
        assertRefused(
                "ck_accounts_email_presence",
                INSERT.formatted("", ""),
                UUID.randomUUID(),
                "TEACHER",
                "INVITED",
                "Sam",
                null,
                null);
    }

    @Test
    @DisplayName("FR-09 CR-2 an Unconfirmed account holds no password, an Active one must")
    void should_refuseAPasswordBeforeTheMailboxIsProven() {
        var id = accounts.customer("eve@example.com", "Eve Novak", false);

        assertThatThrownBy(() -> execute("update accounts set password_hash = '{bcrypt}x' where id = ?", id))
                .hasMessageContaining("ck_accounts_password_presence");
        assertThatThrownBy(() ->
                        execute("update accounts set status = 'ACTIVE', email_confirmed_at = now() where id = ?", id))
                .hasMessageContaining("ck_accounts_password_presence");
    }

    @Test
    @DisplayName("ADR-004 §1 E-1 a customer can never become staff, nor staff a customer; staff may change role")
    void should_forbidChangingBetweenCustomerAndStaff() {
        var customer = accounts.customer("ana@example.com", "Ana Ruiz", true);
        var teacher = accounts.active("mira@example.com", "Mira Chen", com.example.studiobooking.accounts.Role.TEACHER);

        assertThatThrownBy(() -> execute("update accounts set role = 'ADMIN' where id = ?", customer))
                .hasMessageContaining("an account cannot change between customer and staff");
        assertThatThrownBy(() -> execute("update accounts set role = 'CUSTOMER' where id = ?", teacher))
                .hasMessageContaining("an account cannot change between customer and staff");
        execute("update accounts set role = 'ADMIN' where id = ?", teacher);
        assertThat(jdbc.sql("select role from accounts where id = ?")
                        .param(teacher)
                        .query(String.class)
                        .single())
                .isEqualTo("ADMIN");
    }

    @Test
    @DisplayName("ADR-004 §3 link tokens: a hash is 32 bytes, an account's tokens go with it")
    void should_checkTokens() {
        var id = accounts.invited("jo@example.com", "Jo Park", com.example.studiobooking.accounts.Role.TEACHER);
        var insert =
                "insert into account_tokens (id, account_id, purpose, token_hash, expires_at, created_at) values (?, ?, ?, ?, now() + interval '1 hour', now())";

        assertRefused("ck_account_tokens_hash_length", insert, UUID.randomUUID(), id, "SET_PASSWORD", new byte[5]);
        assertRefused("ck_account_tokens_purpose", insert, UUID.randomUUID(), id, "HACK", new byte[32]);
        execute(insert, UUID.randomUUID(), id, "SET_PASSWORD", new byte[32]);
        assertRefused("uq_account_tokens_token_hash", insert, UUID.randomUUID(), id, "SET_PASSWORD", new byte[32]);
        execute("delete from accounts where id = ?", id);
        assertThat(jdbc.sql("select count(*) from account_tokens")
                        .query(Long.class)
                        .single())
                .isZero();
    }

    @Test
    @DisplayName("ADR-005 the outbox accepts only the ten known templates and JSON object payloads")
    void should_checkTheOutbox() {
        var insert =
                "insert into email_outbox (id, template, recipient_email, payload, next_attempt_at) values (?, ?, 'a@example.com', cast(? as jsonb), now())";

        execute(insert, UUID.randomUUID(), "ACCOUNT_CLOSED", "{}");
        assertRefused("ck_email_outbox_template", insert, UUID.randomUUID(), "SPAM", "{}");
        assertRefused("ck_email_outbox_payload_object", insert, UUID.randomUUID(), "SET_PASSWORD", "[1]");
    }
}
