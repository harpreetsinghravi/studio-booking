package com.example.studiobooking.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * NFR-12 limits. The defaults are the requirement; only the per-IP sign-in limit is configurable
 * ({@code APP_LOGIN_IP_LIMIT}) because a whole E2E or k6 run signs in from one address. API tests assert the
 * defaults exactly.
 */
@ConfigurationProperties("app.login")
record AbuseLimitProperties(@DefaultValue("30") int ipLimit) {}
