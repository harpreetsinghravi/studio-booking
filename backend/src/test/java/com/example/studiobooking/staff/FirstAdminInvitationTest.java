package com.example.studiobooking.staff;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.FirstAdminResult;
import com.example.studiobooking.accounts.StaffAccountStore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

class FirstAdminInvitationTest {

    private final StaffAccountStore store = Mockito.mock(StaffAccountStore.class);

    private FirstAdminInvitation with(String email) {
        return new FirstAdminInvitation(new FirstAdminInvitation.Properties(email), store);
    }

    @Test
    @DisplayName("AC-01.1 with no Active admin the configured address is invited")
    void should_inviteTheConfiguredAddress() {
        when(store.inviteFirstAdmin("Studio owner", "owner@example.com")).thenReturn(FirstAdminResult.INVITED);

        with("owner@example.com").run();

        verify(store).inviteFirstAdmin("Studio owner", "owner@example.com");
    }

    @Test
    @DisplayName("AC-01.2 with an Active admin nothing is created and no email is queued")
    void should_doNothingWhenAnAdminIsActive() {
        when(store.activeAdminExists()).thenReturn(true);

        with("owner@example.com").run();

        verify(store, never()).inviteFirstAdmin(any(), any());
    }

    @Test
    @DisplayName("FR-73 with no address configured nothing happens, and start-up goes on")
    void should_skipWhenNoAddressIsConfigured() {
        with(" ").run();
        with(null).run();

        verify(store, never()).inviteFirstAdmin(any(), any());
    }

    @Test
    @DisplayName(
            "S-4 a refused address (a customer or other staff) is logged, not escalated, and doesn't fail start-up")
    void should_surviveARefusal() {
        when(store.inviteFirstAdmin(any(), any())).thenReturn(FirstAdminResult.REFUSED);

        with("ana@example.com").onApplicationReady();

        verify(store).inviteFirstAdmin("Studio owner", "ana@example.com");
    }
}
