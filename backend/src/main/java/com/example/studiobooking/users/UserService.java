package com.example.studiobooking.users;

import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.users.dto.CreateUserRequest;
import com.example.studiobooking.users.dto.UpdateUserRequest;
import com.example.studiobooking.users.dto.UserResponse;
import com.example.studiobooking.users.dto.UserSort;
import com.example.studiobooking.users.dto.UserSummaryResponse;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** User administration. ADMIN only (also enforced per URL in SecurityConfig: defence in depth). */
@Service
@Transactional(readOnly = true)
@PreAuthorize("hasRole('ADMIN')")
public class UserService {

    private final UserRepository users;
    private final UserMapper mapper;
    private final PasswordEncoder passwordEncoder;
    private final PasswordPolicy passwordPolicy;

    UserService(
            UserRepository users, UserMapper mapper, PasswordEncoder passwordEncoder, PasswordPolicy passwordPolicy) {
        this.users = users;
        this.mapper = mapper;
        this.passwordEncoder = passwordEncoder;
        this.passwordPolicy = passwordPolicy;
    }

    public PageResponse<UserSummaryResponse> list(
            int page, int size, UserSort sort, @Nullable String q, @Nullable Role role, @Nullable UserStatus status) {
        var result =
                users.findAll(UserSpecifications.matching(q, role, status), PageRequest.of(page, size, sort.sort()));
        return PageResponse.of(result, mapper::toSummary);
    }

    public UserResponse get(UUID id) {
        return mapper.toResponse(find(id));
    }

    @Transactional
    public UserResponse create(CreateUserRequest request) {
        var email = User.normalizeEmail(request.email());
        if (users.existsByEmail(email)) {
            throw duplicateEmail();
        }
        passwordPolicy.check("initialPassword", request.initialPassword());
        var user = new User(
                email, request.displayName(), request.roles(), passwordEncoder.encode(request.initialPassword()));
        return mapper.toResponse(users.saveAndFlush(user));
    }

    /**
     * Applies the change only if {@code expectedVersion} (from If-Match) is current. Administrators can't remove
     * their own ADMIN role or deactivate themselves, so the system always keeps at least the acting admin.
     */
    @Transactional
    public UserResponse update(UUID id, long expectedVersion, UpdateUserRequest request, UUID actingUserId) {
        var user = find(id);
        if (!Long.valueOf(expectedVersion).equals(user.getVersion())) {
            throw new PreconditionFailedException();
        }
        if (id.equals(actingUserId)
                && (!request.roles().contains(Role.ADMIN) || request.status() != UserStatus.ACTIVE)) {
            throw new BusinessRuleException(
                    "self-lockout", "You can't remove your own administrator role or deactivate your own account.");
        }
        user.update(request.displayName(), request.roles(), request.status());
        return mapper.toResponse(users.saveAndFlush(user));
    }

    private User find(UUID id) {
        return users.findById(id).orElseThrow(() -> new NotFoundException("This user doesn't exist."));
    }

    static ConflictException duplicateEmail() {
        return new ConflictException("duplicate-email", "A user with this email address already exists");
    }
}
