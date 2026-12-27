package com.example.studiobooking.auth;

import com.example.studiobooking.common.error.BadRequestException;
import com.example.studiobooking.common.error.ConflictException;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.common.web.OwnAccountHeader;
import com.example.studiobooking.common.web.WholeUuid;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Collections;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * A change to one's own data names the account it is meant for, and is refused when somebody else is signed in
 * (ADR-009). All tabs of a browser share one session, so a page loaded for one person can send its request as another.
 *
 * <p>It runs after authorization, so 401 and 403 are settled, and before Spring MVC reads anything of the request. The
 * header is only compared with the session's account: it is never looked up and never selects an account.
 * Not a bean, like {@link AccountSessionFilter}: SecurityConfig adds it to the chain.
 */
public final class NamedAccountFilter extends OncePerRequestFilter {

    private static final Set<String> READING = Set.of("GET", "HEAD", "OPTIONS");

    private final RequestMatcher ownData =
            PathPatternRequestMatcher.withDefaults().matcher("/api/v1/me/**");

    private final HandlerExceptionResolver errors;

    public NamedAccountFilter(HandlerExceptionResolver errors) {
        this.errors = errors;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return READING.contains(request.getMethod()) || !ownData.matches(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        // Authorization let only a signed-in customer come this far; anything else is refused all the same.
        if (authentication == null || !(authentication.getPrincipal() instanceof AppUserPrincipal principal)) {
            errors.resolveException(request, response, null, new BadRequestException());
            return;
        }
        var values = Collections.list(request.getHeaders(OwnAccountHeader.NAME));
        Optional<UUID> named = values.size() == 1 ? WholeUuid.parse(values.getFirst()) : Optional.empty();
        if (named.isEmpty()) {
            errors.resolveException(request, response, null, new BadRequestException());
            return;
        }
        if (!named.get().equals(principal.id())) {
            SecurityLog.denied("different-account", principal.id());
            errors.resolveException(
                    request,
                    response,
                    null,
                    new ConflictException(
                            "different-account", "A different account is signed in, so nothing was changed."));
            return;
        }
        chain.doFilter(request, response);
    }
}
