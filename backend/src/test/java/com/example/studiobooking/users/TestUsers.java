package com.example.studiobooking.users;

import java.util.Set;
import java.util.UUID;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Test fixture: creates users directly (bypassing admin authorization). Each test uses its own unique emails. */
@Component
public class TestUsers {

    private final UserRepository users;
    private final PasswordEncoder encoder;

    TestUsers(UserRepository users, PasswordEncoder encoder) {
        this.users = users;
        this.encoder = encoder;
    }

    public static String uniqueEmail(String prefix) {
        return prefix + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.com";
    }

    @Transactional
    public UUID create(String email, String displayName, String password, Set<Role> roles) {
        return users.saveAndFlush(new User(email, displayName, roles, encoder.encode(password)))
                .getId();
    }

    @Transactional
    public void setStatus(UUID id, UserStatus status) {
        var user = users.findById(id).orElseThrow();
        user.update(user.getDisplayName(), user.getRoles(), status);
    }

    @Transactional(readOnly = true)
    public UserStatus status(UUID id) {
        return users.findById(id).orElseThrow().getStatus();
    }
}
