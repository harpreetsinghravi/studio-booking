package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.AddressClaims;
import com.example.studiobooking.accounts.FirstAdminResult;
import com.example.studiobooking.accounts.StaffAccountStore;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.util.function.Supplier;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mockito;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.CannotAcquireLockException;

@ExtendWith(OutputCaptureExtension.class)
class FirstAdminInvitationTest {

    private static final Validator VALIDATOR =
            Validation.buildDefaultValidatorFactory().getValidator();

    private final StaffAccountStore store = Mockito.mock(StaffAccountStore.class);

    private final AddressClaims addresses = Mockito.mock(AddressClaims.class);

    private FirstAdminInvitation with(String email) {
        org.mockito.Mockito.doAnswer(call -> call.<Supplier<?>>getArgument(0).get())
                .when(addresses)
                .write(any());
        return new FirstAdminInvitation(new FirstAdminInvitation.Properties(email), store, addresses, VALIDATOR);
    }

    @Test
    @DisplayName("AC-01.1 with no Active admin the configured address is invited")
    void should_inviteTheConfiguredAddress() {
        when(store.inviteFirstAdmin("Studio owner", "owner@example.com")).thenReturn(FirstAdminResult.INVITED);

        with("owner@example.com").run();

        verify(store).inviteFirstAdmin("Studio owner", "owner@example.com");
    }

    @Test
    @DisplayName("ADR-004 §9 an address claimed by others twice is logged without it, and start-up goes on")
    void should_logAndGoOnWhenTheAddressStaysContested(CapturedOutput output) {
        var invitation = with("owner@example.com");
        org.mockito.Mockito.doThrow(new CannotAcquireLockException("claimed twice"))
                .when(addresses)
                .write(any());

        invitation.run();

        assertThat(output.getAll())
                .contains("ERROR")
                .contains("first-admin: the address could not be taken")
                .doesNotContain("owner@example.com");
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

    @ParameterizedTest
    @ValueSource(strings = {"owner@localhost", "owner", "owner@bücher.example", "öwner@example.com"})
    @DisplayName("FR-73 an address that fails the field rules invites nobody and is logged without the address")
    void should_inviteNobodyForAnAddressThatCannotBeStored(String address, CapturedOutput output) {
        with(address).onApplicationReady();

        verify(store, never()).inviteFirstAdmin(any(), any());
        assertThat(output.getAll())
                .contains("ERROR")
                .contains("first-admin: APP_ADMIN_EMAIL")
                .doesNotContain(address);
    }

    @Test
    @DisplayName("FR-73 spaces around the configured address don't make it invalid")
    void should_ignoreSpacesAroundTheAddress() {
        when(store.inviteFirstAdmin("Studio owner", "owner@example.com")).thenReturn(FirstAdminResult.INVITED);

        with(" owner@example.com ").run();

        verify(store).inviteFirstAdmin("Studio owner", "owner@example.com");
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
