package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.AccountStatus;
import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.accounts.dto.SessionAccount;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.security.SessionEnded;
import com.example.studiobooking.support.MutableClock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;

/** ADR-004 §5 and NFR-11: the per-request account check, with a fixed clock. */
class AccountSessionFilterTest {

    private static final Instant SIGNED_IN = Instant.parse("2027-01-12T09:00:00Z");

    private final MutableClock clock = new MutableClock();
    private final Map<UUID, SessionAccount> accounts = new HashMap<>();
    private final UUID id = UUID.randomUUID();
    private final AccountSessionFilter filter = new AccountSessionFilter(
            a -> Optional.ofNullable(accounts.get(a)), clock, (request, response, handler, error) -> null);

    @BeforeEach
    void setUp() {
        clock.set(SIGNED_IN);
        accounts.put(id, account(Role.TEACHER, 0));
        signIn(Role.TEACHER, 0);
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    private SessionAccount account(Role role, int epoch) {
        return new SessionAccount(id, "Mira", "mira@example.com", role, AccountStatus.ACTIVE, epoch);
    }

    private void signIn(Role role, int epoch) {
        var principal = new AppUserPrincipal(id, role.authorityNames(), epoch, SIGNED_IN);
        SecurityContextHolder.getContext()
                .setAuthentication(
                        UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
    }

    private MockHttpServletRequest run() throws Exception {
        var request = new MockHttpServletRequest();
        request.getSession(true);
        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());
        return request;
    }

    private boolean ended(MockHttpServletRequest request) {
        return request.getAttribute(SessionEnded.REQUEST_ATTRIBUTE) != null;
    }

    @Test
    @DisplayName("NFR-11 a session is valid 1 second before its 12th hour and over 1 second after it")
    void should_endTheSessionAfterTwelveHours() throws Exception {
        clock.set(SIGNED_IN.plus(Duration.ofHours(12)).minusSeconds(1));
        assertThat(ended(run())).isFalse();

        clock.set(SIGNED_IN.plus(Duration.ofHours(12)).plusSeconds(1));
        var request = run();

        assertThat(ended(request)).isTrue();
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
    }

    @Test
    @DisplayName("FR-21 FR-77 a changed session epoch ends the session")
    void should_endTheSessionWhenTheEpochChanged() throws Exception {
        accounts.put(id, account(Role.TEACHER, 1));

        assertThat(ended(run())).isTrue();
    }

    @Test
    @DisplayName("a session that a parallel request has just ended is over, not an error")
    void should_acceptASessionThatHasAlreadyEnded() throws Exception {
        accounts.clear();
        var request = new MockHttpServletRequest();
        request.setSession(new MockHttpSession() {
            @Override
            public void invalidate() {
                throw new IllegalStateException("Session already invalidated");
            }
        });
        var chain = new MockFilterChain();

        filter.doFilter(request, new MockHttpServletResponse(), chain);

        assertThat(ended(request)).isTrue();
        assertThat(chain.getRequest()).as("the request goes on, signed out").isNotNull();
    }

    @Test
    @DisplayName("FR-77 an account that is gone, deactivated or invited (no longer returned) ends the session")
    void should_endTheSessionWhenTheAccountIsGone() throws Exception {
        accounts.remove(id);

        assertThat(ended(run())).isTrue();
    }

    @Test
    @DisplayName("FR-79 the authorities are rebuilt from the account's current role on every request")
    void should_reloadTheRole() throws Exception {
        accounts.put(id, account(Role.ADMIN, 0));

        run();

        var authentication = SecurityContextHolder.getContext().getAuthentication();
        assertThat(authentication.getAuthorities())
                .extracting(Object::toString)
                .containsExactlyInAnyOrder("ROLE_ADMIN", "ROLE_STAFF");
        var principal = (AppUserPrincipal) authentication.getPrincipal();
        assertThat(principal.authenticatedAt())
                .as("the 12 h clock keeps running")
                .isEqualTo(SIGNED_IN);
    }

    @Test
    @DisplayName("FR-79 a demotion takes the admin authority away from the next request")
    void should_dropAuthoritiesOnDemotion() throws Exception {
        signIn(Role.ADMIN, 0);
        accounts.put(id, account(Role.TEACHER, 0));

        run();

        assertThat(SecurityContextHolder.getContext().getAuthentication().getAuthorities())
                .extracting(Object::toString)
                .containsExactlyInAnyOrder("ROLE_TEACHER", "ROLE_STAFF");
    }

    @Test
    @DisplayName("NFR-11 an anonymous request passes through untouched")
    void should_ignoreAnonymousRequests() throws Exception {
        SecurityContextHolder.clearContext();

        assertThat(ended(run())).isFalse();
    }

    /** The order of a password change in another tab: this request was let in before, and is checked after. */
    private MockHttpServletRequest runWithSessionHolding(int epochInSession) throws Exception {
        var principal = new AppUserPrincipal(id, Role.TEACHER.authorityNames(), epochInSession, SIGNED_IN);
        var held = SecurityContextHolder.createEmptyContext();
        held.setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities()));
        var request = new MockHttpServletRequest();
        request.getSession(true).setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, held);
        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());
        return request;
    }

    @Test
    @DisplayName("FR-25 a request in flight does not end the session a password change has just renewed")
    void should_keepASessionRenewedMeanwhile() throws Exception {
        accounts.put(id, account(Role.TEACHER, 1));

        var request = runWithSessionHolding(1);

        assertThat(ended(request)).isFalse();
        assertThat(request.getSession(false)).isNotNull();
        assertThat(((MockHttpSession) request.getSession(false)).isInvalid()).isFalse();
        var principal = (AppUserPrincipal)
                SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        assertThat(principal.sessionEpoch()).isEqualTo(1);
    }

    @Test
    @DisplayName("FR-25 a session that still holds the old epoch is ended")
    void should_endASessionStillHoldingTheOldEpoch() throws Exception {
        accounts.put(id, account(Role.TEACHER, 1));

        var request = runWithSessionHolding(0);

        assertThat(ended(request)).isTrue();
        assertThat(request.getSession(false)).isNull();
    }
}
