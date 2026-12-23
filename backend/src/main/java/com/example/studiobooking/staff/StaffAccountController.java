package com.example.studiobooking.staff;

import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffSort;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.web.ETags;
import com.example.studiobooking.common.web.PageBounds;
import com.example.studiobooking.common.web.PageResponse;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/** Contract tag "admin": staff-account management. Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/admin/staff-accounts")
@Tag(name = "admin")
class StaffAccountController {

    private final StaffAccountService staff;

    StaffAccountController(StaffAccountService staff) {
        this.staff = staff;
    }

    @GetMapping
    PageResponse<StaffAccountView> listStaffAccounts(
            @RequestParam(defaultValue = "0") @Min(value = 0, message = "Page must be 0 or more") int page,
            @RequestParam(defaultValue = "20")
                    @Min(value = 1, message = "Size must be between 1 and 100")
                    @Max(value = 100, message = "Size must be between 1 and 100")
                    int size,
            @RequestParam(defaultValue = StaffSort.P_NAME_ASC)
                    @Parameter(
                            schema =
                                    @Schema(
                                            allowableValues = {
                                                StaffSort.P_NAME_ASC,
                                                StaffSort.P_NAME_DESC,
                                                StaffSort.P_CREATED_AT_DESC,
                                                StaffSort.P_CREATED_AT_ASC
                                            }))
                    String sort,
            @RequestParam(required = false) @Nullable StaffStatus status) {
        PageBounds.requireReachable(page, size);
        var staffSort = StaffSort.fromParam(sort)
                .orElseThrow(() -> new RequestValidationException("sort", "invalid", "Choose a valid sort order"));
        return staff.list(page, size, staffSort, status);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<StaffAccountView> inviteStaff(@Valid @RequestBody InviteStaffRequest request) {
        var created = staff.invite(request);
        var location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location)
                .eTag(ETags.of(created.version()))
                .body(created);
    }

    @GetMapping("/{staffId}")
    ResponseEntity<StaffAccountView> getStaffAccount(@PathVariable UUID staffId) {
        var account = staff.get(staffId);
        return ResponseEntity.ok().eTag(ETags.of(account.version())).body(account);
    }

    @PutMapping("/{staffId}/role")
    ResponseEntity<StaffAccountView> changeStaffRole(
            @PathVariable UUID staffId,
            @Parameter(required = true) @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) @Nullable
                    String ifMatch,
            @Valid @RequestBody ChangeStaffRoleRequest request) {
        var changed = staff.changeRole(staffId, ETags.requireVersion(ifMatch), request.role());
        return ResponseEntity.ok().eTag(ETags.of(changed.version())).body(changed);
    }

    @PostMapping("/{staffId}/deactivate")
    StaffAccountView deactivateStaff(@PathVariable UUID staffId) {
        return staff.deactivate(staffId);
    }
}
