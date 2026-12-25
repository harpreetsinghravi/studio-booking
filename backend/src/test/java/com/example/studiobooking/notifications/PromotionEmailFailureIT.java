package com.example.studiobooking.notifications;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import com.example.studiobooking.support.TestPrincipals;
import jakarta.mail.internet.MimeMessage;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/** AC-28.7: the mail server is down when somebody is promoted; the seat stays theirs and the email is tried again. */
@IntegrationTest
class PromotionEmailFailureIT {

    @MockitoBean
    JavaMailSender mailSender;

    @Autowired
    MockMvc mvc;

    @Autowired
    EmailSender sender;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Test
    @DisplayName("AC-28.7 a failing mail server undoes no promotion, and the email is retried")
    void should_keepThePromotion() throws Exception {
        accounts.reset();
        clock.set(Instant.parse("2027-01-10T17:00:00Z"));
        when(mailSender.createMimeMessage()).thenAnswer(call -> new JavaMailSenderImpl().createMimeMessage());
        doThrow(new MailSendException("down")).when(mailSender).send(any(MimeMessage.class));
        var mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        var ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        var pots = classes.scheduled(mira, "Pinch pots", "2027-01-16T10:00", 1);
        UUID caras = tx.execute(status -> classes.booking(pots, classes.customerWhoNeverSignsIn()));
        tx.executeWithoutResult(status -> classes.entry(pots, ana));

        mvc.perform(post("/api/v1/staff/bookings/" + caras + "/cancel")
                        .with(TestPrincipals.signedInAt(mira, Role.TEACHER, clock.instant()))
                        .with(csrf()))
                .andExpect(status().isOk());
        sender.sendDue();

        assertThat(promotion()).isEqualTo("PENDING 1 CONFIRMED");
        doNothing().when(mailSender).send(any(MimeMessage.class));
        clock.advance(EmailSender.BACKOFF.getFirst());
        sender.sendDue();
        assertThat(promotion()).isEqualTo("SENT 2 CONFIRMED");
    }

    private String promotion() {
        return tx.execute(status -> jdbc.sql("""
                        select concat_ws(' ', m.status, m.attempts, b.status)
                        from email_outbox m, bookings b
                        where m.template = 'SEAT_PROMOTED' and b.source = 'PROMOTION'""").query(String.class).single());
    }
}
