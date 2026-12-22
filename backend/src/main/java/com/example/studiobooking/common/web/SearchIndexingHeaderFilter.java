package com.example.studiobooking.common.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Adds {@code X-Robots-Tag: noindex} to every API response until the studio goes public (NFR-29, setting
 * {@code APP_SEARCH_INDEXING}, default false). It runs first in the chain, ahead of Spring Security, so errors and
 * 401/403/404 answers carry it too. nginx adds the same header to static responses and none for {@code /api/}, so it
 * is never duplicated (architecture §10).
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
public class SearchIndexingHeaderFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-Robots-Tag";

    private final boolean indexingAllowed;

    SearchIndexingHeaderFilter(@Value("${app.search-indexing:false}") boolean indexingAllowed) {
        this.indexingAllowed = indexingAllowed;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!indexingAllowed) {
            response.setHeader(HEADER, "noindex");
        }
        chain.doFilter(request, response);
    }
}
