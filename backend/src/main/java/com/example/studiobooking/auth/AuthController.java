package com.example.studiobooking.auth;

import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.users.UserAccounts;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.web.authentication.logout.CookieClearingLogoutHandler;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.authentication.session.SessionAuthenticationStrategy;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfLogoutHandler;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Contract tag "auth". JSON session login for the SPA. Since Spring Security 6 a custom login endpoint must
 * save the SecurityContext explicitly; this controller does that, rotates the session id and CSRF token, and
 * implements logout itself so it appears in the generated OpenAPI document.
 */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "auth")
class AuthController {

    private final AuthenticationManager authenticationManager;
    private final SecurityContextRepository securityContextRepository;
    private final SessionAuthenticationStrategy sessionStrategy;
    private final UserAccounts accounts;
    private final CsrfLogoutHandler csrfLogout;
    private final SecurityContextHolderStrategy contextHolder = SecurityContextHolder.getContextHolderStrategy();

    AuthController(
            AuthenticationManager authenticationManager,
            SecurityContextRepository securityContextRepository,
            SessionAuthenticationStrategy loginSessionStrategy,
            UserAccounts accounts,
            CsrfTokenRepository csrfTokenRepository) {
        this.authenticationManager = authenticationManager;
        this.securityContextRepository = securityContextRepository;
        this.sessionStrategy = loginSessionStrategy;
        this.accounts = accounts;
        this.csrfLogout = new CsrfLogoutHandler(csrfTokenRepository);
    }

    /** Loading the deferred token makes the repository write the XSRF-TOKEN cookie. */
    @GetMapping("/csrf")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void getCsrfToken(@Parameter(hidden = true) CsrfToken token) {
        token.getToken();
    }

    @PostMapping("/login")
    CurrentUserResponse login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        var authentication = authenticationManager.authenticate(
                UsernamePasswordAuthenticationToken.unauthenticated(request.email(), request.password()));
        sessionStrategy.onAuthentication(authentication, httpRequest, httpResponse);
        var context = contextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        contextHolder.setContext(context);
        securityContextRepository.saveContext(context, httpRequest, httpResponse);
        if (!(authentication.getPrincipal() instanceof AppUserPrincipal principal)) {
            throw new InsufficientAuthenticationException("Unexpected principal");
        }
        return accounts.findActive(principal.id())
                .map(CurrentUserResponse::of)
                .orElseThrow(() -> new InsufficientAuthenticationException("Account not active"));
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(
            HttpServletRequest request, HttpServletResponse response, @Parameter(hidden = true) Authentication auth) {
        new SecurityContextLogoutHandler().logout(request, response, auth);
        csrfLogout.logout(request, response, auth);
        new CookieClearingLogoutHandler("SESSION").logout(request, response, auth);
    }

    /** Re-reads the account so a disabled or locked user's session stops working here. */
    @GetMapping("/me")
    CurrentUserResponse getCurrentUser(
            @AuthenticationPrincipal AppUserPrincipal principal,
            HttpServletRequest request,
            HttpServletResponse response,
            @Parameter(hidden = true) Authentication auth) {
        var account = accounts.findActive(principal.id());
        if (account.isEmpty()) {
            new SecurityContextLogoutHandler().logout(request, response, auth);
            throw new InsufficientAuthenticationException("Account not active");
        }
        return CurrentUserResponse.of(account.get());
    }
}
