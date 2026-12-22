package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountCredentials;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.AppUserPrincipal;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.InsufficientAuthenticationException;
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

    private final SignInService signInService;
    private final SecurityContextRepository securityContextRepository;
    private final SessionAuthenticationStrategy sessionStrategy;
    private final AccountCredentials credentials;
    private final CsrfLogoutHandler csrfLogout;
    private final SecurityContextHolderStrategy contextHolder = SecurityContextHolder.getContextHolderStrategy();

    AuthController(
            SignInService signInService,
            SecurityContextRepository securityContextRepository,
            SessionAuthenticationStrategy loginSessionStrategy,
            AccountCredentials credentials,
            CsrfTokenRepository csrfTokenRepository) {
        this.signInService = signInService;
        this.securityContextRepository = securityContextRepository;
        this.sessionStrategy = loginSessionStrategy;
        this.credentials = credentials;
        this.csrfLogout = new CsrfLogoutHandler(csrfTokenRepository);
    }

    /**
     * The only request that issues the XSRF-TOKEN cookie: loading the deferred token writes one if the request
     * carries none, and keeps the one it carries otherwise.
     */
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
        var authentication = signInService.signIn(request.email(), request.password(), httpRequest.getRemoteAddr());
        sessionStrategy.onAuthentication(authentication, httpRequest, httpResponse);
        var context = contextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        contextHolder.setContext(context);
        securityContextRepository.saveContext(context, httpRequest, httpResponse);
        if (!(authentication.getPrincipal() instanceof AppUserPrincipal principal)) {
            throw new InsufficientAuthenticationException("Unexpected principal");
        }
        return credentials
                .findSessionAccount(principal.id())
                .map(CurrentUserResponse::of)
                .orElseThrow(SessionEndedException::new);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(
            HttpServletRequest request, HttpServletResponse response, @Parameter(hidden = true) Authentication auth) {
        new SecurityContextLogoutHandler().logout(request, response, auth);
        csrfLogout.logout(request, response, auth);
        new CookieClearingLogoutHandler("SESSION").logout(request, response, auth);
    }

    /** The session filter already checked the account; this reads its current data for the SPA's guards. */
    @GetMapping("/me")
    CurrentUserResponse getCurrentUser(@AuthenticationPrincipal AppUserPrincipal principal) {
        return credentials
                .findSessionAccount(principal.id())
                .map(CurrentUserResponse::of)
                .orElseThrow(SessionEndedException::new);
    }
}
