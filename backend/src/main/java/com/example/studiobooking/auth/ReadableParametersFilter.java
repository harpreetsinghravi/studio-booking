package com.example.studiobooking.auth;

import com.example.studiobooking.common.error.BadRequestException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * Has Tomcat decode the query (and a POST's form body) before anything else reads a parameter, and answers 400 when it
 * can't. Tomcat's exception quotes the name and value, which can be somebody's name or address (NFR-16): left to the
 * CSRF check or to Spring MVC it is logged whole. Only its type and the path are logged here.
 * Not a bean, like {@link AccountSessionFilter}: SecurityConfig adds it to the chain.
 */
public final class ReadableParametersFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(ReadableParametersFilter.class);

    private final HandlerExceptionResolver errors;

    public ReadableParametersFilter(HandlerExceptionResolver errors) {
        this.errors = errors;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        try {
            // Asking for any one name decodes them all. One name, because asking for the whole map would also have
            // the request firewall judge every name sent.
            request.getParameter("_csrf");
        } catch (InvalidParameterException e) {
            log.info("unreadable parameters error={} path={}", e.getClass().getSimpleName(), request.getRequestURI());
            errors.resolveException(request, response, null, new BadRequestException());
            return;
        }
        chain.doFilter(request, response);
    }
}
