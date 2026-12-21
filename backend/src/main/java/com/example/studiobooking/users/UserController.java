package com.example.studiobooking.users;

import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.web.ETags;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.users.dto.CreateUserRequest;
import com.example.studiobooking.users.dto.UpdateUserRequest;
import com.example.studiobooking.users.dto.UserResponse;
import com.example.studiobooking.users.dto.UserSort;
import com.example.studiobooking.users.dto.UserSummaryResponse;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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

/** Contract tag "users". Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/users")
@Tag(name = "users")
class UserController {

    private final UserService userService;

    UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping
    PageResponse<UserSummaryResponse> listUsers(
            @RequestParam(defaultValue = "0") @Min(value = 0, message = "Page must be 0 or more") int page,
            @RequestParam(defaultValue = "20")
                    @Min(value = 1, message = "Size must be between 1 and 100")
                    @Max(value = 100, message = "Size must be between 1 and 100")
                    int size,
            @RequestParam(defaultValue = UserSort.P_DISPLAY_NAME_ASC)
                    @Parameter(
                            schema =
                                    @Schema(
                                            allowableValues = {
                                                UserSort.P_DISPLAY_NAME_ASC,
                                                UserSort.P_DISPLAY_NAME_DESC,
                                                UserSort.P_EMAIL_ASC,
                                                UserSort.P_EMAIL_DESC,
                                                UserSort.P_CREATED_AT_DESC,
                                                UserSort.P_CREATED_AT_ASC
                                            }))
                    String sort,
            @RequestParam(required = false)
                    @Size(max = 100, message = "Search must be 100 characters or fewer")
                    @Nullable
                    String q,
            @RequestParam(required = false) @Nullable Role role,
            @RequestParam(required = false) @Nullable UserStatus status) {
        var userSort = UserSort.fromParam(sort)
                .orElseThrow(
                        () -> new RequestValidationException("sort", "AllowedValues", "Choose a valid sort order"));
        return userService.list(page, size, userSort, q, role, status);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<UserResponse> createUser(@Valid @RequestBody CreateUserRequest request) {
        var created = userService.create(request);
        var location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location)
                .eTag(ETags.of(created.version()))
                .body(created);
    }

    @GetMapping("/{id}")
    ResponseEntity<UserResponse> getUser(@PathVariable UUID id) {
        var user = userService.get(id);
        return ResponseEntity.ok().eTag(ETags.of(user.version())).body(user);
    }

    @PutMapping("/{id}")
    ResponseEntity<UserResponse> updateUser(
            @PathVariable UUID id,
            @RequestHeader(name = "If-Match", required = false) @Nullable String ifMatch,
            @Valid @RequestBody UpdateUserRequest request,
            @Parameter(hidden = true) @AuthenticationPrincipal AppUserPrincipal principal) {
        var expectedVersion = ETags.requireVersion(ifMatch);
        var updated = userService.update(id, expectedVersion, request, principal.id());
        return ResponseEntity.ok().eTag(ETags.of(updated.version())).body(updated);
    }
}
