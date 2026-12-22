package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.web.PageResponse;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

class StaffAccountServiceTest {

    private final StaffAccountStore store = Mockito.mock(StaffAccountStore.class);
    private final StaffAccountService service = new StaffAccountService(store);

    private final StaffAccountView view = new StaffAccountView(
            UUID.randomUUID(),
            "Mira Chen",
            "mira@example.com",
            StaffRole.TEACHER,
            StaffStatus.INVITED,
            Instant.parse("2027-01-04T09:00:00Z"),
            null,
            0);

    @Test
    @DisplayName("AC-03.1 inviting passes name, email and role to the store, and nothing else")
    void should_inviteThroughTheStore() {
        when(store.invite("Mira Chen", "mira@example.com", StaffRole.TEACHER)).thenReturn(view);

        var result = service.invite(new InviteStaffRequest("Mira Chen", "mira@example.com", StaffRole.TEACHER));

        assertThat(result).isSameAs(view);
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
}
