package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;

/** FR-73 start-up invitation against a real database: the outbox row is the "email sent". */
@IntegrationTest
@TestPropertySource(properties = "app.bootstrap.admin-email=Owner@Example.com")
class FirstAdminInvitationIT {

    private static final String EMAIL = "owner@example.com";

    @Autowired
    FirstAdminInvitation invitation;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    StaffAccountStore store;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    org.springframework.transaction.support.TransactionTemplate tx;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
    }

    @Test
    @DisplayName("AC-01.1 a fresh installation gets an Invited admin and a 72-hour set-password email")
    void should_inviteTheFirstAdmin() {
        invitation.run();

        assertThat(accounts.countByEmail(EMAIL)).isEqualTo(1);
        var account = jdbc.sql("select role, status, created_by from accounts where email = :e")
                .param("e", EMAIL)
                .query()
                .singleRow();
        assertThat(account).containsEntry("role", "ADMIN").containsEntry("status", "INVITED");
        assertThat(account.get("created_by").toString())
                .as("start-up is the system actor")
                .isEqualTo("00000000-0000-0000-0000-000000000000");
        var mails = outbox.rowsTo(EMAIL);
        assertThat(mails).hasSize(1);
        assertThat(mails.getFirst()).containsEntry("template", "SET_PASSWORD").containsEntry("status", "PENDING");
        assertThat(mails.getFirst().get("payload").toString())
                .contains("/set-password#token=")
                .contains("\"validHours\"")
                .contains("72");
        var hours = jdbc.sql("select extract(epoch from expires_at - created_at) / 3600 from account_tokens")
                .query(Double.class)
                .single();
        assertThat(hours).isEqualTo(72.0);
    }

    @Test
    @DisplayName("AC-01.2 with an Active admin a restart creates no admin and sends no email")
    void should_doNothingWhenTheAdminIsActive() {
        accounts.active(EMAIL, "Olu Adeyemi", Role.ADMIN);

        invitation.run();
        invitation.run();

        assertThat(accounts.count()).isEqualTo(1);
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("AC-01.4 a still-Invited admin whose link expired gets a new link on restart, and stays one admin")
    void should_sendANewLinkOnRestart() {
        var start = Instant.parse("2027-01-04T09:00:00Z");
        clock.set(start);
        invitation.run();
        var first = outbox.latestToken(EMAIL);

        clock.set(start.plus(Duration.ofHours(72)).plusSeconds(60));
        invitation.run();

        assertThat(accounts.count()).isEqualTo(1);
        assertThat(outbox.rowsTo(EMAIL)).hasSize(2);
        assertThat(outbox.latestToken(EMAIL)).isNotEqualTo(first);
        var superseded = jdbc.sql("select count(*) from account_tokens where superseded_at is not null")
                .query(Long.class)
                .single();
        assertThat(superseded).as("the old link is superseded").isEqualTo(1);
    }

    @Test
    @DisplayName("AC-01.5 an unfinished customer sign-up with the address gives way: its link and unsent email too")
    void should_takeOverAnUnfinishedSignUp() {
        var signUp = accounts.customer(EMAIL, "Eve Novak", false);
        var oldToken = insertOpenSignUpLink(signUp);

        invitation.run();

        assertThat(accounts.count()).as("no customer row stays").isEqualTo(1);
        assertThat(jdbc.sql("select role || ' ' || status from accounts")
                        .query(String.class)
                        .single())
                .isEqualTo("ADMIN INVITED");
        assertThat(outbox.rowsTo(EMAIL))
                .singleElement()
                .satisfies(mail -> assertThat(mail.get("template")).isEqualTo("SET_PASSWORD"));
        assertThat(jdbc.sql("select count(*) from account_tokens where token_hash = sha256(decode(:raw, 'hex'))")
                        .param("raw", oldToken)
                        .query(Long.class)
                        .single())
                .isZero();
    }

    /** A link and its queued email, as sign-up leaves them. Returns the raw token's bytes in hex. */
    private String insertOpenSignUpLink(java.util.UUID accountId) {
        var raw = "ab".repeat(32);
        tx.executeWithoutResult(status -> {
            jdbc.sql("""
                            insert into account_tokens (id, account_id, purpose, token_hash, expires_at, created_at)
                            values (gen_random_uuid(), :id, 'CONFIRM_EMAIL', sha256(decode(:raw, 'hex')),
                                    now() + interval '1 day', now())""").param("id", accountId).param("raw", raw).update();
            jdbc.sql("""
                            insert into email_outbox (id, template, recipient_email, payload, next_attempt_at)
                            values (gen_random_uuid(), 'CONFIRM_EMAIL', :email, '{}', now() + interval '1 day')""").param("email", EMAIL).update();
        });
        return raw;
    }

    @Test
    @DisplayName("S-4 an address that belongs to a customer is refused: nothing changes, no email, no escalation")
    void should_refuseACustomerAddress() {
        accounts.customer(EMAIL, "Ana Ruiz", true);

        invitation.run();

        assertThat(accounts.count()).isEqualTo(1);
        assertThat(jdbc.sql("select role from accounts").query(String.class).single())
                .isEqualTo("CUSTOMER");
        assertThat(outbox.count()).isZero();
    }

    @Test
    @DisplayName("S-4 an address that belongs to other staff (a teacher, even an Invited one) is refused")
    void should_refuseOtherStaff() {
        accounts.invited(EMAIL, "Mira Chen", Role.TEACHER);

        invitation.run();

        assertThat(jdbc.sql("select role from accounts").query(String.class).single())
                .isEqualTo("TEACHER");
        assertThat(outbox.count()).isZero();
    }

    private boolean hasOpenLink(String email) {
        return jdbc.sql("""
                        select count(*) from account_tokens t join accounts a on a.id = t.account_id
                        where a.email = :email and t.consumed_at is null and t.superseded_at is null""").param("email", email).query(Long.class).single() > 0;
    }

    @Test
    @DisplayName("S-4 after APP_ADMIN_EMAIL is corrected, the link sent to the mistyped address stops working")
    void should_withdrawTheLinkOfAMistypedAddress() {
        store.inviteFirstAdmin("Studio owner", "ownre@example.com");
        var colleague = TestAccounts.uniqueEmail("teacher");
        store.invite("Mira Chen", colleague, com.example.studiobooking.accounts.dto.StaffRole.TEACHER);

        invitation.run();

        assertThat(hasOpenLink("ownre@example.com")).isFalse();
        assertThat(hasOpenLink(EMAIL)).isTrue();
        assertThat(hasOpenLink(colleague))
                .as("only first-admin links are withdrawn")
                .isTrue();
    }

    @Test
    @DisplayName("S-4 a refused address withdraws nothing")
    void should_withdrawNothingWhenRefused() {
        store.inviteFirstAdmin("Studio owner", "first@example.com");
        accounts.customer(EMAIL, "Ana Ruiz", true);

        invitation.run();

        assertThat(hasOpenLink("first@example.com")).isTrue();
    }
}
