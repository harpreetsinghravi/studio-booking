package com.example.studiobooking.config;

import com.example.studiobooking.auth.SessionAccounts;
import com.example.studiobooking.support.TestPrincipals;
import java.time.Clock;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;

/**
 * Lets web-slice tests in other packages import the package-private security configuration, with a session lookup
 * that finds the accounts {@link TestPrincipals} signed in.
 */
@TestConfiguration(proxyBeanMethods = false)
@Import(SecurityConfig.class)
public class TestSecurityImports {

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    @Bean
    SessionAccounts sessionAccounts() {
        return TestPrincipals::sessionAccount;
    }
}
