package com.example.studiobooking.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.jspecify.annotations.Nullable;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.security.web.util.matcher.RequestMatcher;

/**
 * Lets one endpoint alone issue a CSRF token. Two requests that arrive without the cookie would otherwise each be
 * answered with a different token, and the browser can end up sending the cookie of one with the header copied from
 * the other. Every other request reads the token it carries; clearing it (sign-in, sign-out) works everywhere.
 */
class EndpointCsrfTokenRepository implements CsrfTokenRepository {

    private final CsrfTokenRepository cookies;
    private final RequestMatcher issuer;

    EndpointCsrfTokenRepository(CsrfTokenRepository cookies, RequestMatcher issuer) {
        this.cookies = cookies;
        this.issuer = issuer;
    }

    @Override
    public CsrfToken generateToken(HttpServletRequest request) {
        return cookies.generateToken(request);
    }

    /** A token generated elsewhere is compared (and so refused) but never sent. */
    @Override
    public void saveToken(@Nullable CsrfToken token, HttpServletRequest request, HttpServletResponse response) {
        if (token == null || issuer.matches(request)) {
            cookies.saveToken(token, request, response);
        }
    }

    @Override
    public @Nullable CsrfToken loadToken(HttpServletRequest request) {
        return cookies.loadToken(request);
    }
}
