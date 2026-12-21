package com.example.studiobooking.auth;

import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.users.LoginOutcome;
import com.example.studiobooking.users.Role;
import com.example.studiobooking.users.UserAccounts;
import java.util.stream.Collectors;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.LockedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

/**
 * Email + password authentication against the users module. Replaces DaoAuthenticationProvider because that
 * checks lock state before the password, which reveals locked accounts to anyone who knows an email address.
 */
@Component
class AccountAuthenticationProvider implements AuthenticationProvider {

    private final UserAccounts accounts;

    AccountAuthenticationProvider(UserAccounts accounts) {
        this.accounts = accounts;
    }

    @Override
    public Authentication authenticate(Authentication authentication) {
        var email = authentication.getName();
        var password = String.valueOf(authentication.getCredentials());
        return switch (accounts.authenticate(email, password)) {
            case LoginOutcome.Authenticated(var account) -> {
                var principal = new AppUserPrincipal(
                        account.id(),
                        account.email(),
                        account.displayName(),
                        account.roles().stream().map(Role::name).collect(Collectors.toSet()));
                yield UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities());
            }
            case LoginOutcome.Rejected() -> throw new BadCredentialsException("Bad credentials");
            case LoginOutcome.Locked() -> throw new LockedException("Account locked");
        };
    }

    @Override
    public boolean supports(Class<?> authentication) {
        return UsernamePasswordAuthenticationToken.class.isAssignableFrom(authentication);
    }
}
