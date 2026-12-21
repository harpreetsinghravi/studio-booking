package com.example.studiobooking.users;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.studiobooking.common.error.BusinessRuleException;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.users.dto.CreateUserRequest;
import com.example.studiobooking.users.dto.UpdateUserRequest;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mapstruct.factory.Mappers;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

class UserServiceTest {

    private final UserRepository users = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final UserService service =
            new UserService(users, Mappers.getMapper(UserMapper.class), encoder, new PasswordPolicy());

    @Test
    void createRejectsADuplicateEmailIgnoringCase() {
        when(users.existsByEmail("ada@example.com")).thenReturn(true);

        assertThatThrownBy(() -> service.create(
                        new CreateUserRequest("Ada@Example.com", "Ada", Set.of(Role.USER), "a long passphrase")))
                .isInstanceOf(ConflictException.class)
                .hasMessage("A user with this email address already exists");
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void createRejectsACommonPassword() {
        assertThatThrownBy(() -> service.create(
                        new CreateUserRequest("ada@example.com", "Ada", Set.of(Role.USER), "123456789012")))
                .isInstanceOfSatisfying(
                        RequestValidationException.class,
                        e -> assertThat(e.errors())
                                .singleElement()
                                .satisfies(error -> assertThat(error.field()).isEqualTo("initialPassword")));
    }

    @Test
    void createStoresOnlyTheHash() {
        when(encoder.encode("a long passphrase")).thenReturn("{bcrypt}hash");
        when(users.saveAndFlush(any())).thenAnswer(call -> call.getArgument(0));

        var created =
                service.create(new CreateUserRequest("ada@example.com", "Ada", Set.of(Role.USER), "a long passphrase"));

        assertThat(created.email()).isEqualTo("ada@example.com");
        verify(users).saveAndFlush(any(User.class));
    }

    @Test
    void updateOfAMissingUserIsNotFound() {
        var id = UUID.randomUUID();
        when(users.findById(id)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.update(id, 0, update(Set.of(Role.USER), UserStatus.ACTIVE), UUID.randomUUID()))
                .isInstanceOf(NotFoundException.class);
    }

    private static User persisted(User user, long version) {
        ReflectionTestUtils.setField(user, "version", version);
        return user;
    }

    @Test
    void updateWithAStaleVersionFails() {
        var id = UUID.randomUUID();
        when(users.findById(id))
                .thenReturn(Optional.of(persisted(new User("a@example.com", "A", Set.of(Role.USER), "h"), 0)));

        assertThatThrownBy(() -> service.update(id, 5, update(Set.of(Role.USER), UserStatus.ACTIVE), UUID.randomUUID()))
                .isInstanceOf(PreconditionFailedException.class);
    }

    @Test
    void adminsCantRemoveTheirOwnAdminRoleOrDeactivateThemselves() {
        var id = UUID.randomUUID();
        when(users.findById(id))
                .thenReturn(Optional.of(
                        persisted(new User("a@example.com", "A", Set.of(Role.ADMIN, Role.USER), "h"), 0)));

        assertThatThrownBy(() -> service.update(id, 0, update(Set.of(Role.USER), UserStatus.ACTIVE), id))
                .isInstanceOf(BusinessRuleException.class);
        assertThatThrownBy(() -> service.update(id, 0, update(Set.of(Role.ADMIN), UserStatus.DISABLED), id))
                .isInstanceOf(BusinessRuleException.class);
    }

    @Test
    void updateAppliesChanges() {
        var id = UUID.randomUUID();
        var user = persisted(new User("a@example.com", "A", Set.of(Role.USER), "h"), 0);
        when(users.findById(id)).thenReturn(Optional.of(user));
        when(users.saveAndFlush(user)).thenReturn(user);

        var updated =
                service.update(id, 0, update(Set.of(Role.USER, Role.ADMIN), UserStatus.DISABLED), UUID.randomUUID());

        assertThat(updated.status()).isEqualTo(UserStatus.DISABLED);
        assertThat(updated.roles()).containsExactly(Role.ADMIN, Role.USER);
    }

    private static UpdateUserRequest update(Set<Role> roles, UserStatus status) {
        return new UpdateUserRequest("New name", roles, status);
    }
}
