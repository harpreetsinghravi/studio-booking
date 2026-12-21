# Security: Spring Security 7.2 for a same-origin Angular SPA

Sources: Spring Security 7.2 reference: Servlet CSRF (incl. `csrf.spa()`), Authentication persistence, What's new 7.0/7.2 · OWASP ASVS 5.0 / Cheat Sheets (Session Management, Authentication, Password Storage) · factory `security-checklist` skill.

## 1. Model
Session cookie authentication (ADR-006). The SPA and API are same-origin (nginx serves `/` and proxies `/api`). No JWT, no tokens in browser storage.

## 2. SecurityFilterChain (lambda DSL only; `.and()`, `authorizeRequests` and Ant/Mvc matchers were removed in 7.0)
```java
@Bean
SecurityFilterChain api(HttpSecurity http) throws Exception {
  http
    .authorizeHttpRequests(a -> a
        .requestMatchers(HttpMethod.POST, "/api/v1/auth/login").permitAll()
        .requestMatchers(HttpMethod.GET, "/api/v1/auth/csrf").permitAll()
        .requestMatchers("/actuator/health/**").permitAll()
        .requestMatchers("/api/**").authenticated()
        .anyRequest().denyAll())
    .csrf(c -> c.spa())                              // Security 7: cookie XSRF-TOKEN + SPA-aware request handler (BREACH-safe)
    .exceptionHandling(e -> e.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED))) // no login redirects for an API
    .sessionManagement(s -> s.sessionFixation(f -> f.changeSessionId()).maximumSessions(3))
    .logout(l -> l.logoutUrl("/api/v1/auth/logout").logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler()))
    .headers(h -> h.contentSecurityPolicy(csp -> csp.policyDirectives("default-src 'none'; frame-ancestors 'none'"))
                   .frameOptions(f -> f.deny()));
  return http.build();
}
```
- Swagger and api-docs matchers are added only in the `local` profile chain.
- Verified 2026-12-20 (Security 7.2.1 source): `csrf.spa()` = `CookieCsrfTokenRepository.withHttpOnlyFalse()` + `SpaCsrfTokenRequestHandler`. Define the repository as a bean and pass it after `spa()` (`csrf.spa().csrfTokenRepository(bean)`) so the login controller can rotate the same cookie. `GET /api/v1/auth/csrf` takes a `CsrfToken` argument (hide it from springdoc with `@Parameter(hidden = true)`) and calls `getToken()`, which loads the deferred token and writes the cookie.
- Custom login rotation: run `CompositeSessionAuthenticationStrategy(ChangeSessionIdAuthenticationStrategy, CsrfAuthenticationStrategy(repository))` after `authenticate()`. Implement logout as a controller too (SecurityContextLogoutHandler + CsrfLogoutHandler + clear `SESSION`) and disable the logout filter, so it appears in the OpenAPI document and the contract check.
- Don't use `DaoAuthenticationProvider` for lockout: its pre-authentication checks reveal locked/disabled accounts before the password is verified. The template's `AccountAuthenticationProvider` verifies the password first and compares against a dummy hash for unknown emails, so response time doesn't reveal which emails exist.
- Route Security's 401/403 through the MVC advice: an `AuthenticationEntryPoint`/`AccessDeniedHandler` that calls the `handlerExceptionResolver` bean, so filter errors return the same ProblemDetail JSON.

## 3. JSON login endpoint
Use a custom `POST /api/v1/auth/login` controller calling `AuthenticationManager`. Then **explicitly save the context** (Security 6+ requires it): `SecurityContextHolder.setContext(ctx); securityContextRepository.saveContext(ctx, req, res);` with `DelegatingSecurityContextRepository(RequestAttribute..., HttpSession...)`. Call `request.changeSessionId()` if a session already exists (fixation). Return the current-user DTO.
- Failed logins: generic message ("Email or password is incorrect"). Lock out after 5 failures in 15 min (per account + IP), with a timed unlock. Log the security event (no password).
- `GET /api/v1/auth/me` → user + roles (drives the SPA guards).

## 4. Session cookie
`server.servlet.session.cookie.http-only=true`, `secure=true` (prod), `same-site=lax`, name `SESSION`/`JSESSIONID` (no app name). Idle timeout 30 min (`server.servlet.session.timeout`). Spring Session JDBC only when running more than one instance (Phase 3+ decision).

## 5. Passwords
`PasswordEncoderFactories.createDelegatingPasswordEncoder()` (bcrypt default, upgradeable via `{id}` prefixes). Policy per OWASP/NIST 800-63B: min 12 chars, no composition rules, check against a breached/common list (top-N file in resources), allow paste. Rehash on login when the encoder upgrades.

## 6. Authorization
- `@EnableMethodSecurity`. Role checks (`@PreAuthorize("hasRole('ADMIN')")`) on service methods **plus ownership/visibility checks in queries** (e.g., `findByIdAndRequesterId` for customers). Not visible → 404, not 403 (don't reveal existence).
- Deny by default: a new endpoint without an explicit rule is unreachable (`denyAll` fallback for non-`/api` paths, authenticated for `/api`, then a method rule).
- Every endpoint has negative tests for each role (testing.md).
- MFA (Security 7.0 added it) is out of MVP scope unless the SRS requires it.

## 7. Other
- CORS disabled (same-origin). The dev proxy (`ng serve` proxy.conf) keeps it same-origin locally.
- Actuator exposes `health,info` only. `health.show-details=never` publicly.
- Rate-limit login and expensive endpoints at nginx (Phase 3 config).
- Never log request bodies, credentials, session ids or full PII. Mask emails in logs.
- Dependency scanning (OWASP dependency-check / Trivy) is in G6.
