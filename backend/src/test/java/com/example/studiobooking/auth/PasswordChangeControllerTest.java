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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;

/** FR-25 the session that changes the password goes on, whatever another request does to it meanwhile. */
class PasswordChangeControllerTest {

    private final PasswordChangeController controller =
            new PasswordChangeController(null, null, new HttpSessionSecurityContextRepository());

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("FR-25 a session ended between the check and the new id: no error, a new session with the new epoch")
    void should_startAgainWhenTheSessionEndsMeanwhile() {
        var request = new MockHttpServletRequest() {
            private boolean interrupted;

            @Override
            public String changeSessionId() {
                if (!interrupted) {
                    interrupted = true;
                    getSession(false).invalidate();
                    throw new IllegalStateException("Session already invalidated");
                }
                return super.changeSessionId();
            }
        };
        request.getSession(true);
        var principal = new AppUserPrincipal(UUID.randomUUID(), Role.CUSTOMER.authorityNames(), 0, Instant.EPOCH);

        controller.keepSignedIn(principal, 1, request, new MockHttpServletResponse());

        var held = (SecurityContext) request.getSession(false)
                .getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY);
        assertThat(((AppUserPrincipal) held.getAuthentication().getPrincipal()).sessionEpoch())
                .isEqualTo(1);
    }
}
