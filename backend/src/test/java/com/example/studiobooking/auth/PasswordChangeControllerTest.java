package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.common.security.AppUserPrincipal;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;

/** FR-25 the session that changes the password goes on; one that ended meanwhile stays ended. */
class PasswordChangeControllerTest {

    private final PasswordChangeController controller = new PasswordChangeController(null, null);
    private final AppUserPrincipal principal =
            new AppUserPrincipal(UUID.randomUUID(), Role.CUSTOMER.authorityNames(), 0, Instant.EPOCH);

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("FR-25 the session goes on under a new id with the new epoch")
    void should_renewTheSession() {
        var request = new MockHttpServletRequest();
        var before = request.getSession(true).getId();

        controller.keepSignedIn(principal, 1, request);

        assertThat(request.getSession(false).getId()).isNotEqualTo(before);
        var held = (SecurityContext) request.getSession(false)
                .getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        assertThat(((AppUserPrincipal) held.getAuthentication().getPrincipal()).sessionEpoch())
                .isEqualTo(1);
    }

    @Test
    @DisplayName("FR-18 a session that has ended: none is made")
    void should_notMakeASession() {
        var request = new MockHttpServletRequest();

        controller.keepSignedIn(principal, 1, request);

        assertThat(request.getSession(false)).isNull();
    }

    @Test
    @DisplayName("FR-18 a session ended between the check and the new id: no error and none made")
    void should_stayEndedWhenTheSessionEndsMeanwhile() {
        var request = new MockHttpServletRequest() {
            @Override
            public String changeSessionId() {
                getSession(false).invalidate();
                throw new IllegalStateException("Session already invalidated");
            }
        };
        request.getSession(true);

        controller.keepSignedIn(principal, 1, request);

        assertThat(request.getSession(false)).isNull();
    }
}
