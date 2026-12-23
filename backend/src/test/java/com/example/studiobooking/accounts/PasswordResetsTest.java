package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

/** Who gets a reset email (FR-20). No Spring context. */
class PasswordResetsTest {

    private final AccountRepository accounts = mock(AccountRepository.class);
    private final AccountTokens tokens = mock(AccountTokens.class);
    private final Notifications notifications = mock(Notifications.class);
    private final EmailConfirmations confirmations = mock(EmailConfirmations.class);
    private final PasswordResets resets = new PasswordResets(
            accounts, tokens, notifications, confirmations, new LinkProperties("https://studio.example"));

    @Test
    @DisplayName("AC-06.1 an Active account gets a 60-minute link, found by its address in any letter case")
    void should_sendToAnActiveAccount() {
        var account = Account.invitedStaff("Mira Chen", "mira@example.com", Role.TEACHER);
        account.activateWithPassword("{noop}x");
        var id = UUID.randomUUID();
        ReflectionTestUtils.setField(account, "id", id);
        when(accounts.findByEmailForUpdate("mira@example.com")).thenReturn(Optional.of(account));
        when(tokens.issue(id, LinkPurpose.RESET_PASSWORD, Duration.ofMinutes(60)))
                .thenReturn("the-token");

        resets.sendResetLink(" Mira@Example.COM ");

        var sent = ArgumentCaptor.forClass(EmailRequest.class);
        verify(notifications).enqueue(sent.capture());
        assertThat(sent.getValue().template()).isEqualTo(EmailTemplate.RESET_PASSWORD);
        assertThat(sent.getValue().recipient()).isEqualTo("mira@example.com");
        assertThat(sent.getValue().payload())
                .containsEntry("link", "https://studio.example/set-password#token=the-token")
                .containsEntry("validMinutes", "60");
    }

    @Test
    @DisplayName("AC-16.6 an unfinished sign-up gets a new sign-up link instead of a reset link")
    void should_sendASignUpLinkToAnUnconfirmedCustomer() {
        var account = Account.unconfirmedCustomer("Eve Novak", "eve@example.com", null, java.time.Instant.EPOCH);
        when(accounts.findByEmailForUpdate("eve@example.com")).thenReturn(Optional.of(account));

        resets.sendResetLink("eve@example.com");

        verify(confirmations).sendAnother(account);
        verifyNoInteractions(tokens, notifications);
    }

    @Test
    @DisplayName("AC-06.2 an unknown address and an Invited account get nothing")
    void should_sendNothingOtherwise() {
        when(accounts.findByEmailForUpdate(eq("zed@example.com"))).thenReturn(Optional.empty());
        when(accounts.findByEmailForUpdate(eq("jo@example.com")))
                .thenReturn(Optional.of(Account.invitedStaff("Jo Park", "jo@example.com", Role.TEACHER)));

        resets.sendResetLink("zed@example.com");
        resets.sendResetLink("jo@example.com");

        verifyNoInteractions(tokens, notifications);
        verify(accounts).findByEmailForUpdate("jo@example.com");
    }
}
