package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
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
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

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
}
