package com.example.studiobooking.users;

import java.util.Set;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Creates the first administrator when the users table is empty and both
 * {@code app.bootstrap.admin-email} and {@code app.bootstrap.admin-password} are set (from environment
 * variables, never committed). Does nothing once any user exists.
 */
@Component
class BootstrapAdmin implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(BootstrapAdmin.class);

    @ConfigurationProperties("app.bootstrap")
    record Properties(@Nullable String adminEmail, @Nullable String adminPassword) {}

    private final Properties properties;
    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final PasswordPolicy passwordPolicy;

    BootstrapAdmin(
            Properties properties,
            UserRepository users,
            PasswordEncoder passwordEncoder,
            PasswordPolicy passwordPolicy) {
        this.properties = properties;
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.passwordPolicy = passwordPolicy;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        var email = properties.adminEmail();
        var password = properties.adminPassword();
        if (email == null || email.isBlank() || password == null || password.isBlank() || users.count() > 0) {
            return;
        }
        if (password.length() < 12) {
            throw new IllegalStateException("app.bootstrap.admin-password must be at least 12 characters");
        }
        passwordPolicy.check("app.bootstrap.admin-password", password);
        users.save(new User(email, "Administrator", Set.of(Role.ADMIN, Role.USER), passwordEncoder.encode(password)));
        log.info("Created the first administrator account");
    }
}
