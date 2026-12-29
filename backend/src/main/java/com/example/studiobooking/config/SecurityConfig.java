package com.example.studiobooking.config;

import com.example.studiobooking.auth.AccountSessionFilter;
import com.example.studiobooking.auth.NamedAccountFilter;
import com.example.studiobooking.auth.ReadableParametersFilter;
import com.example.studiobooking.auth.SessionAccounts;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.security.LongPasswordEncoder;
import java.time.Clock;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.authorization.AuthenticatedAuthorizationManager;
import org.springframework.security.authorization.AuthorityAuthorizationManager;
import org.springframework.security.authorization.AuthorizationManagers;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.context.DelegatingSecurityContextRepository;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.HeaderWriterFilter;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * Same-origin SPA security (spring-expertise security.md): session cookie, SPA CSRF (cookie XSRF-TOKEN read by
 * Angular, issued by GET /auth/csrf only), JSON 401/403 problems, deny by default. Login and logout are controllers in the
 * auth module; this chain only authorizes.
 */
@Configuration(proxyBeanMethods = false)
@EnableMethodSecurity
class SecurityConfig {

    @Bean
    @Order(2)
    SecurityFilterChain apiSecurity(
            HttpSecurity http,
            ProblemSecurityHandlers problemHandlers,
            CsrfTokenRepository csrfTokenRepository,
            SecurityContextRepository securityContextRepository,
            SessionAccounts sessionAccounts,
            @Qualifier("handlerExceptionResolver") HandlerExceptionResolver errors,
            Clock clock)
            throws Exception {
        http.authorizeHttpRequests(authorize -> authorize
                        // Public (architecture §4.2). Later increments add their own public paths here.
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/csrf", "/api/v1/studio")
                        .permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/classes", "/api/v1/classes/*")
                        .permitAll()
                        .requestMatchers(
                                HttpMethod.POST,
                                "/api/v1/auth/login",
                                "/api/v1/auth/link-checks",
                                "/api/v1/auth/password-resets",
                                "/api/v1/auth/password-sets")
                        .permitAll()
                        // Sign-up is for people without a session (contract x-roles: VISITOR).
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/sign-up")
                        .anonymous()
                        // A new sign-up link, and the link to a new address: no session, or a customer's. Staff have no
                        // such links.
                        .requestMatchers(
                                HttpMethod.POST,
                                "/api/v1/auth/email-confirmations",
                                "/api/v1/auth/email-confirmations/resend")
                        .access(AuthorizationManagers.anyOf(
                                AuthenticatedAuthorizationManager.anonymous(),
                                AuthorityAuthorizationManager.hasRole("CUSTOMER")))
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info")
                        .permitAll()
                        // Any signed-in account, whatever its role.
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/logout")
                        .authenticated()
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/me")
                        .authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/password-change")
                        .authenticated()
                        // Role areas. Services repeat the rule with @PreAuthorize (defence in depth, FR-81).
                        .requestMatchers("/api/v1/admin/**")
                        .hasRole("ADMIN")
                        .requestMatchers("/api/v1/staff/**")
                        .hasRole("STAFF")
                        .requestMatchers("/api/v1/me/**")
                        .hasRole("CUSTOMER")
                        // Everything else is denied until a contract operation names it.
                        .requestMatchers("/api/**")
                        .denyAll()
                        .anyRequest()
                        .denyAll())
                // A query or form body that can't be decoded is answered before the CSRF check or anything else reads
                // it
                // (NFR-16). After the header writer, so the 400 carries the security headers.
                .addFilterAfter(new ReadableParametersFilter(errors), HeaderWriterFilter.class)
                // Account re-read per request: epoch, 12 h limit, role reload (ADR-004 §5). After the header writer, so
                // the error it answers itself when the lookup fails carries the security headers; before CSRF and
                // authorization, which must see the current account.
                .addFilterAfter(new AccountSessionFilter(sessionAccounts, clock, errors), HeaderWriterFilter.class)
                // A change to one's own data names its account (ADR-009): after authorization, so 401 and 403 come
                // first, and before anything of the request is read.
                .addFilterAfter(new NamedAccountFilter(errors), AuthorizationFilter.class)
                // Double-submit cookie for the SPA, with our repository bean so sign-in and sign-out clear the same
                // cookie. Not the spa() preset: its handler loads the token on every request, so any response could
                // issue one. The plain handler loads it only to check a change or to answer GET /auth/csrf. The token
                // is never written into a response body, so the preset's BREACH masking protects nothing here.
                .csrf(csrf -> csrf.csrfTokenRepository(csrfTokenRepository)
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
                .securityContext(context -> context.securityContextRepository(securityContextRepository))
                .exceptionHandling(exceptions ->
                        exceptions.authenticationEntryPoint(problemHandlers).accessDeniedHandler(problemHandlers))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                .headers(headers -> headers.contentSecurityPolicy(
                                csp -> csp.policyDirectives("default-src 'none'; frame-ancestors 'none'"))
                        .frameOptions(frame -> frame.deny()));
        return http.build();
    }

    /** Swagger UI and /v3/api-docs, only where springdoc is enabled (local profile and contract tests). */
    @Bean
    @Order(1)
    @ConditionalOnBooleanProperty("springdoc.api-docs.enabled")
    SecurityFilterChain apiDocsSecurity(HttpSecurity http) throws Exception {
        http.securityMatcher(
                        "/v3/api-docs", "/v3/api-docs.yaml", "/v3/api-docs/**", "/swagger-ui.html", "/swagger-ui/**")
                .authorizeHttpRequests(authorize -> authorize.anyRequest().permitAll())
                .csrf(AbstractHttpConfigurer::disable);
        return http.build();
    }

    @Bean
    CsrfTokenRepository csrfTokenRepository() {
        var cookies = CookieCsrfTokenRepository.withHttpOnlyFalse();
        cookies.setCookieCustomizer(cookie -> cookie.sameSite("Lax").path("/"));
        return new EndpointCsrfTokenRepository(
                cookies, PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.GET, "/api/v1/auth/csrf"));
    }

    @Bean
    SecurityContextRepository securityContextRepository() {
        return new DelegatingSecurityContextRepository(
                new RequestAttributeSecurityContextRepository(), new HttpSessionSecurityContextRepository());
    }

    /**
     * bcrypt, pre-hashed above its 72-byte input (ADR-008); the {id} prefix lets us upgrade the algorithm later
     * (rehash on login).
     */
    @Bean
    PasswordEncoder passwordEncoder() {
        return new LongPasswordEncoder();
    }
}
