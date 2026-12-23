package com.example.studiobooking.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * NFR-12 limits. The defaults are the requirement. Configurable only for gate and load-test stacks: the per-IP sign-in
 * limit ({@code APP_LOGIN_IP_LIMIT}), because a whole E2E or k6 run signs in from one address, and the confirmation
 * emails per address ({@code APP_CONFIRMATION_EMAIL_LIMIT}), because test helpers sign up many "+" variants of one
 * mailbox. API tests assert the defaults exactly.
 */
@ConfigurationProperties("app.login")
record AbuseLimitProperties(
        @DefaultValue("30") int ipLimit, @DefaultValue("5") int confirmationLimit) {}
