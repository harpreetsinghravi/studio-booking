package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.AddressClaims;
import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.LockedStaffAccount;
import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.classes.TeachingSchedule;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.web.PageResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.mockito.Mockito;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

class StaffAccountServiceTest {

    private final StaffAccountStore store = Mockito.mock(StaffAccountStore.class);
    private final TeachingSchedule teaching = Mockito.mock(TeachingSchedule.class);
    private final AddressClaims addresses = Mockito.mock(AddressClaims.class);
    private final StaffAccountService service = new StaffAccountService(store, teaching, addresses);

    private final StaffAccountView view = new StaffAccountView(
            UUID.randomUUID(),
            "Mira Chen",
            "mira@example.com",
            StaffRole.TEACHER,
            StaffStatus.INVITED,
            Instant.parse("2027-01-04T09:00:00Z"),
            null,
            0);

    private void runCommands() {
        when(addresses.write(ArgumentMatchers.any()))
                .thenAnswer(call -> call.<Supplier<?>>getArgument(0).get());
    }

    @Test
    @DisplayName("AC-03.1 inviting passes name, email and role to the store, and nothing else")
    void should_inviteThroughTheStore() {
        runCommands();
        when(store.lockActiveAdmin(actor)).thenReturn(true);
        when(store.invite("Mira Chen", "mira@example.com", StaffRole.TEACHER)).thenReturn(view);

        var result = service.invite(new InviteStaffRequest("Mira Chen", "mira@example.com", StaffRole.TEACHER));

        assertThat(result).isSameAs(view);
    }

    @Test
    @DisplayName("FR-81 a caller who is no longer an Active admin once their row is locked invites nobody")
    void should_refuseAnInvitationFromAFormerAdmin() {
        runCommands();
        when(store.lockActiveAdmin(actor)).thenReturn(false);
        var request = new InviteStaffRequest("Mira Chen", "mira@example.com", StaffRole.TEACHER);

        assertThatThrownBy(() -> service.invite(request)).isInstanceOf(AccessDeniedException.class);

        verify(store, never()).invite("Mira Chen", "mira@example.com", StaffRole.TEACHER);
    }

    @Test
    @DisplayName("FR-74 listing and reading go through the staff-only store")
    void should_listAndGetThroughTheStore() {
        var page = new PageResponse<>(List.of(view), new PageResponse.PageMetadata(0, 20, 1, 1));
        when(store.list(0, 20, StaffSort.NAME_ASC, StaffStatus.INVITED)).thenReturn(page);
        when(store.get(view.id())).thenReturn(view);

        assertThat(service.list(0, 20, StaffSort.NAME_ASC, StaffStatus.INVITED)).isSameAs(page);
        assertThat(service.get(view.id())).isSameAs(view);
        verify(store).get(view.id());
    }

    private final UUID actor = UUID.randomUUID();

    @BeforeEach
    void signIn() {
        var principal = new AppUserPrincipal(actor, Set.of("ADMIN", "STAFF"), 0, Instant.parse("2027-01-04T09:00:00Z"));
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    private static StaffAccountView account(UUID id, StaffRole role, StaffStatus status) {
        return new StaffAccountView(
                id, "Mira Chen", "mira@example.com", role, status, Instant.parse("2027-01-04T09:00:00Z"), null, 3);
    }

    private UUID locked(StaffRole role, StaffStatus status, boolean onlyAdmin, boolean actorIsAdmin) {
        return locked(UUID.randomUUID(), role, status, onlyAdmin, actorIsAdmin);
    }

    private UUID locked(UUID id, StaffRole role, StaffStatus status, boolean onlyAdmin, boolean actorIsAdmin) {
        when(store.lockForChange(id, actor))
                .thenReturn(new LockedStaffAccount(account(id, role, status), onlyAdmin, actorIsAdmin));
        return id;
    }

    @Test
    @DisplayName("FR-77 deactivating goes to the store; a deactivated account is answered unchanged")
    void should_deactivate() {
        var id = locked(StaffRole.TEACHER, StaffStatus.ACTIVE, false, true);
        when(store.deactivate(id)).thenReturn(view);
        var gone = locked(StaffRole.TEACHER, StaffStatus.DEACTIVATED, false, true);

        assertThat(service.deactivate(id)).isSameAs(view);
        assertThat(service.deactivate(gone).status()).isEqualTo(StaffStatus.DEACTIVATED);
        verify(store, never()).deactivate(gone);
    }

    @Test
    @DisplayName("AC-04.4 nobody deactivates themselves, and the only admin is told why")
    void should_refuseSelfDeactivation() {
        locked(actor, StaffRole.ADMIN, StaffStatus.ACTIVE, true, true);
        assertThatThrownBy(() -> service.deactivate(actor))
                .hasMessage("You can’t deactivate yourself while you’re the only admin.")
                .extracting("type")
                .isEqualTo("self-deactivation");

        locked(actor, StaffRole.ADMIN, StaffStatus.ACTIVE, false, true);
        assertThatThrownBy(() -> service.deactivate(actor)).hasMessage("You can’t deactivate your own account.");
        verify(store, never()).deactivate(actor);
    }

    @Test
    @DisplayName("FR-78 a member who teaches upcoming classes is kept, with the number of classes")
    void should_refuseWhileTheyTeach() {
        var id = locked(StaffRole.TEACHER, StaffStatus.ACTIVE, false, true);
        when(teaching.countUpcomingScheduled(id)).thenReturn(1L, 2L);

        assertThatThrownBy(() -> service.deactivate(id))
                .isInstanceOf(TeachesUpcomingClassesException.class)
                .hasMessage("Mira Chen teaches 1 upcoming class. Reassign or cancel it first.")
                .extracting(e -> ((TeachesUpcomingClassesException) e).extensions())
                .isEqualTo(Map.of("upcomingClassCount", 1L));
        assertThatThrownBy(() -> service.deactivate(id))
                .hasMessage("Mira Chen teaches 2 upcoming classes. Reassign or cancel them first.");
        verify(store, never()).deactivate(id);
    }

    @Test
    @DisplayName("AC-05.2 the only admin is neither demoted nor deactivated")
    void should_keepTheLastAdmin() {
        var id = locked(StaffRole.ADMIN, StaffStatus.ACTIVE, true, true);

        assertThatThrownBy(() -> service.changeRole(id, 3, StaffRole.TEACHER))
                .extracting("type")
                .isEqualTo("last-admin");
        assertThatThrownBy(() -> service.deactivate(id)).extracting("type").isEqualTo("last-admin");
        verify(store, never()).changeRole(id, StaffRole.TEACHER);
        verify(store, never()).deactivate(id);
    }

    @Test
    @DisplayName("FR-79 a role change needs the current version; the same role changes nothing")
    void should_changeRole() {
        var id = locked(StaffRole.TEACHER, StaffStatus.ACTIVE, false, true);
        when(store.changeRole(id, StaffRole.ADMIN)).thenReturn(view);

        assertThatThrownBy(() -> service.changeRole(id, 2, StaffRole.ADMIN))
                .isInstanceOf(PreconditionFailedException.class);
        assertThat(service.changeRole(id, 3, StaffRole.TEACHER).role()).isEqualTo(StaffRole.TEACHER);
        verify(store, never()).changeRole(id, StaffRole.TEACHER);
        assertThat(service.changeRole(id, 3, StaffRole.ADMIN)).isSameAs(view);
    }

    @Test
    @DisplayName("FR-81 an admin demoted while the request waited for the lock changes nothing")
    void should_refuseACallerWhoIsNoLongerAdmin() {
        var id = locked(StaffRole.TEACHER, StaffStatus.ACTIVE, false, false);

        assertThatThrownBy(() -> service.changeRole(id, 3, StaffRole.ADMIN)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.deactivate(id)).isInstanceOf(AccessDeniedException.class);
        verify(store, never()).deactivate(id);
    }

    @Test
    @DisplayName("FR-81 a former admin gets 403, not a refusal that describes the account or the studio")
    void should_checkTheCallerBeforeAnyRule() {
        var onlyAdmin = locked(StaffRole.ADMIN, StaffStatus.ACTIVE, true, false);
        var gone = locked(StaffRole.TEACHER, StaffStatus.DEACTIVATED, false, false);

        for (var id : List.of(onlyAdmin, gone)) {
            assertThatThrownBy(() -> service.changeRole(id, 2, StaffRole.TEACHER))
                    .isInstanceOf(AccessDeniedException.class);
            assertThatThrownBy(() -> service.deactivate(id)).isInstanceOf(AccessDeniedException.class);
        }
    }
}
