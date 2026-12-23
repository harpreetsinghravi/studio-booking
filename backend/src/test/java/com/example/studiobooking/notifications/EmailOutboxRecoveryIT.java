package com.example.studiobooking.notifications;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import jakarta.mail.internet.MimeMessage;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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

/** The queue keeps moving when one row cannot finish normally (NFR-08), and finished rows keep no link (S-3). */
@IntegrationTest
class EmailOutboxRecoveryIT {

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
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    private String first;
    private String second;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.set(T0);
        when(mailSender.createMimeMessage()).thenAnswer(call -> new JavaMailSenderImpl().createMimeMessage());
        first = invite("first");
        second = invite("second");
    }

    private String invite(String prefix) {
        var email = TestAccounts.uniqueEmail(prefix);
        tx.executeWithoutResult(status -> store.invite("Mira Chen", email, StaffRole.TEACHER));
        return email;
    }

    private void update(String sql, String email) {
        tx.executeWithoutResult(status -> jdbc.sql(sql + " where recipient_email = :email")
                .param("email", email)
                .update());
    }

    private String state(String email) {
        return tx.execute(
                status -> jdbc.sql("select status || ':' || attempts from email_outbox where recipient_email = :email")
                        .param("email", email)
                        .query(String.class)
                        .single());
    }

    private boolean hasLink(String email) {
        return tx.execute(status -> jdbc.sql(
                        "select jsonb_exists(payload, 'link') from email_outbox where recipient_email = :email")
                .param("email", email)
                .query(Boolean.class)
                .single());
    }

    @Test
    @DisplayName("NFR-08 a crash during the last attempt: that row ends FAILED and the rows behind it are still sent")
    void should_failAnExhaustedClaimAndKeepSending() {
        // What a process that died during attempt 7 leaves behind: claimed, counted, never recorded.
        tx.executeWithoutResult(status -> jdbc.sql("""
                        update email_outbox set attempts = 7, claimed_until = :until
                        where recipient_email = :email""")
                .param("until", OffsetDateTime.ofInstant(T0.minusSeconds(1), ZoneOffset.UTC))
                .param("email", first)
                .update());

        sender.sendDue();

        assertThat(state(first)).isEqualTo("FAILED:7");
        assertThat(state(second)).isEqualTo("SENT:1");
        assertThat(hasLink(first)).isFalse();
    }

    @Test
    @DisplayName("NFR-08 a row this version cannot read fails on its own; the rest of the batch is sent")
    void should_isolateAnUnreadableRow() {
        // Allowed by the database CHECK, unknown to this version of the application.
        update("update email_outbox set template = 'BOOKING_CONFIRMED'", first);

        assertThat(sender.sendDue()).isEqualTo(2);

        assertThat(state(first)).isEqualTo("PENDING:1");
        assertThat(state(second)).isEqualTo("SENT:1");
    }

    @Test
    @DisplayName("NFR-08 a lock timeout while recording one row leaves it claimed; the rest of the batch is sent")
    void should_carryOnAfterALockTimeout() throws Exception {
        try (var holder = new RowHolder()) {
            doAnswer(call -> {
                        MimeMessage message = call.getArgument(0);
                        if (message.getAllRecipients()[0].toString().equals(first)) {
                            holder.lock(first);
                        }
                        return null;
                    })
                    .when(mailSender)
                    .send(any(MimeMessage.class));

            assertThat(sender.sendDue()).isEqualTo(2);
        }

        assertThat(state(first)).isEqualTo("PENDING:1");
        assertThat(state(second)).isEqualTo("SENT:1");
    }

    @Test
    @DisplayName("NFR-08 an exhausted row that another transaction holds doesn't delay the rows behind it")
    void should_skipAHeldExhaustedRow() throws Exception {
        update("update email_outbox set attempts = 7", first);
        try (var holder = new RowHolder()) {
            holder.lock(first);

            assertThat(sender.sendDue()).isEqualTo(1);

            assertThat(state(second)).isEqualTo("SENT:1");
        }
        sender.sendDue();
        assertThat(state(first)).isEqualTo("FAILED:7");
    }

    /** Holds one outbox row in a transaction of its own until closed (at most 10 s). */
    private final class RowHolder implements AutoCloseable {

        private final ExecutorService thread = Executors.newSingleThreadExecutor();
        private final CountDownLatch release = new CountDownLatch(1);

        void lock(String email) throws InterruptedException {
            var held = new CountDownLatch(1);
            thread.execute(() -> tx.executeWithoutResult(status -> {
                jdbc.sql("select id from email_outbox where recipient_email = :email for update")
                        .param("email", email)
                        .query(UUID.class)
                        .single();
                held.countDown();
                try {
                    release.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(held.await(5, TimeUnit.SECONDS)).isTrue();
        }

        @Override
        public void close() {
            release.countDown();
            thread.close();
        }
    }

    @Test
    @DisplayName("S-3 a sent email keeps no link in the outbox")
    void should_dropTheLinkOnceSent() {
        sender.sendDue();

        assertThat(state(first)).isEqualTo("SENT:1");
        assertThat(hasLink(first)).isFalse();
    }

    @Test
    @DisplayName("S-3 a finally failed email keeps no link; one still waiting for a retry keeps it")
    void should_dropTheLinkOnceFailed() {
        doThrow(new MailSendException("down")).when(mailSender).send(any(MimeMessage.class));
        update("update email_outbox set attempts = 6", first);

        sender.sendDue();

        assertThat(state(first)).isEqualTo("FAILED:7");
        assertThat(hasLink(first)).isFalse();
        assertThat(hasLink(second)).isTrue();
    }
}
