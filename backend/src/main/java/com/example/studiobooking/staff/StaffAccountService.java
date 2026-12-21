package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.StaffAccountStore;
import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.web.PageResponse;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;

/**
 * Staff administration. Admin only: enforced per URL in SecurityConfig and again here (defence in depth, FR-81).
 * The queries behind it are fixed to staff roles, so no customer data can come out (FR-90).
 */
@Service
@PreAuthorize("hasRole('ADMIN')")
public class StaffAccountService {

    private final StaffAccountStore store;

    StaffAccountService(StaffAccountStore store) {
        this.store = store;
    }

    public PageResponse<StaffAccountView> list(int page, int size, StaffSort sort, @Nullable StaffStatus status) {
        return store.list(page, size, sort, status);
    }

    public StaffAccountView get(UUID id) {
        return store.get(id);
    }

    public StaffAccountView invite(InviteStaffRequest request) {
        return store.invite(request.name(), request.email(), request.role());
    }
}
