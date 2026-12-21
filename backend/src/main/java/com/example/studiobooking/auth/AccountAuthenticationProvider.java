package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountCredentials;
import com.example.studiobooking.accounts.LoginOutcome;
import com.example.studiobooking.common.security.AppUserPrincipal;
import java.time.Clock;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

/**
 * Email + password authentication against the accounts module. Replaces DaoAuthenticationProvider, which checks
 * account state before the password and so reveals it to anyone who knows an address (FR-16).
 */
@Component
class AccountAuthenticationProvider implements AuthenticationProvider {

    private final AccountCredentials credentials;
    private final Clock clock;

    AccountAuthenticationProvider(AccountCredentials credentials, Clock clock) {
        this.credentials = credentials;
        this.clock = clock;
    }

    @Override
    public Authentication authenticate(Authentication authentication) {
        var email = authentication.getName();
        var password = String.valueOf(authentication.getCredentials());
        return switch (credentials.authenticate(email, password)) {
            case LoginOutcome.Authenticated(var account) -> {
                var principal = new AppUserPrincipal(
                        account.id(), account.role().authorityNames(), account.sessionEpoch(), clock.instant());
                yield UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities());
            }
            case LoginOutcome.Rejected() -> throw new BadCredentialsException("Bad credentials");
        };
    }

    @Override
    public boolean supports(Class<?> authentication) {
        return UsernamePasswordAuthenticationToken.class.isAssignableFrom(authentication);
    }
}
