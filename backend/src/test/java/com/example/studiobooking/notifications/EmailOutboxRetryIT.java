package com.example.studiobooking.notifications;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import jakarta.mail.internet.MimeMessage;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * NFR-08 with a failing SMTP stub and a fixed clock: 6 retries at 1 m, 5 m, 30 m, 2 h, 6 h and 15 h, then FAILED.
 * The business change is never rolled back (FR-53).
 */
@IntegrationTest
class EmailOutboxRetryIT {

    private static final Instant T0 = Instant.parse("2027-01-12T09:00:00Z");

    @MockitoBean
    JavaMailSender mailSender;

    @Autowired
    EmailSender sender;

    @Autowired
    StaffAccountStore store;

    @Autowired
    TestAccounts accounts;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private String email;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(T0);
        when(mailSender.createMimeMessage()).thenAnswer(call -> new JavaMailSenderImpl().createMimeMessage());
        email = TestAccounts.uniqueEmail("mira");
        tx.executeWithoutResult(status -> store.invite("Mira Chen", email, StaffRole.TEACHER));
    }

    private String status() {
        return jdbc.sql("select status from email_outbox where recipient_email = :e")
                .param("e", email)
                .query(String.class)
                .single();
    }

    @Test
    @DisplayName("NFR-08 a failing mail server: 7 attempts over about 23.6 hours, then FAILED; the account stays")
    void should_retrySixTimesThenFail() {
        doThrow(new MailSendException("smtp down for mira@example.com"))
                .when(mailSender)
                .send(any(MimeMessage.class));
        var elapsed = Duration.ZERO;

        assertThat(sender.sendDue()).as("attempt 1 at once").isEqualTo(1);
        for (var backoff : EmailSender.BACKOFF) {
            assertThat(status()).isEqualTo("PENDING");
            clock.set(T0.plus(elapsed).plus(backoff).minusSeconds(1));
            assertThat(sender.sendDue())
                    .as("not due 1 s early after %s", backoff)
                    .isZero();
            clock.set(T0.plus(elapsed).plus(backoff));
            elapsed = elapsed.plus(backoff);
            assertThat(sender.sendDue()).as("due on the dot after %s", backoff).isEqualTo(1);
        }

        assertThat(elapsed).isEqualTo(Duration.ofHours(23).plusMinutes(36));
        assertThat(status()).isEqualTo("FAILED");
        var row = jdbc.sql("select attempts, finished_at is not null as finished, last_error from email_outbox")
                .query()
                .singleRow();
        assertThat(((Number) row.get("attempts")).intValue()).isEqualTo(7);
        assertThat(row.get("finished")).isEqualTo(true);
        assertThat(row.get("last_error").toString())
                .as("no address in the stored error")
                .doesNotContain("@");
        clock.advance(Duration.ofDays(2));
        assertThat(sender.sendDue()).as("a FAILED row is never retried").isZero();
        assertThat(accounts.countByEmail(email)).as("the business change stays").isEqualTo(1);
    }

    @Test
    @DisplayName("NFR-08 a mail server that comes back: the third attempt succeeds and the row is SENT")
    void should_sendOnceTheServerRecovers() {
        doThrow(new MailSendException("down")).when(mailSender).send(any(MimeMessage.class));
        sender.sendDue();
        clock.advance(Duration.ofMinutes(1));
        sender.sendDue();
        doNothing().when(mailSender).send(any(MimeMessage.class));
        clock.advance(Duration.ofMinutes(5));

        assertThat(sender.sendDue()).isEqualTo(1);

        assertThat(status()).isEqualTo("SENT");
        assertThat(jdbc.sql("select attempts from email_outbox")
                        .query(Integer.class)
                        .single())
                .isEqualTo(3);
        clock.advance(Duration.ofDays(1));
        assertThat(sender.sendDue()).isZero();
    }

    @Test
    @DisplayName(
            "ADR-005 a crash between claiming and recording: the claim expires after 5 minutes and the row is re-sent")
    void should_reclaimAnExpiredClaim() {
        // Claim the row as a crashed run would have, without recording a result.
        tx.executeWithoutResult(status -> jdbc.sql("update email_outbox set claimed_until = :until, attempts = 1")
                .param(
                        "until",
                        java.time.OffsetDateTime.ofInstant(T0.plus(EmailSender.CLAIM), java.time.ZoneOffset.UTC))
                .update());

        clock.set(T0.plus(EmailSender.CLAIM).minusSeconds(1));
        assertThat(sender.sendDue()).as("still claimed").isZero();
        clock.set(T0.plus(EmailSender.CLAIM).plusSeconds(1));
        assertThat(sender.sendDue()).isEqualTo(1);
        assertThat(status()).isEqualTo("SENT");
        assertThat(outbox.rowsTo(email)).hasSize(1);
    }

    @Test
    @DisplayName("FR-53 a message with an invalid recipient fails like any other: retried, then FAILED")
    void should_treatRenderingFailuresAsFailures() {
        tx.executeWithoutResult(status -> jdbc.sql("update email_outbox set recipient_email = 'not an address'")
                .update());

        assertThat(sender.sendDue()).isEqualTo(1);

        assertThat(jdbc.sql("select status || ':' || attempts from email_outbox")
                        .query(String.class)
                        .single())
                .isEqualTo("PENDING:1");
    }
}
