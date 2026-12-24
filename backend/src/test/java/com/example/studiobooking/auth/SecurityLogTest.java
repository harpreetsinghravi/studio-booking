package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.example.studiobooking.common.security.AppUserPrincipal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

/** What an operator can see of attacks on sign-in, and that no address gets into it (NFR-16). */
@ExtendWith(OutputCaptureExtension.class)
class SecurityLogTest {

    private static final String EMAIL = "ana@example.com";
    private static final String IP = "203.0.113.7";
    private static final UUID ID = UUID.fromString("0190a000-0000-7000-8000-000000000001");

    private final Clock clock = Clock.fixed(Instant.parse("2027-01-04T15:00:00Z"), ZoneOffset.UTC);
    private final AuthenticationManager manager = mock(AuthenticationManager.class);
    private SignInService service;

    @BeforeEach
    void setUp() {
        service = new SignInService(manager, new AbuseLimiter(clock, new AbuseLimitProperties(8, 5)), clock);
    }

    @Test
    @DisplayName("sign-ins, refusals, the block and the limit are logged, without the address or the network")
    void should_logWhatHappens(CapturedOutput output) {
        var principal = new AppUserPrincipal(ID, Set.of(), 0, clock.instant());
        when(manager.authenticate(any()))
                .thenReturn(UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of()))
                .thenThrow(new BadCredentialsException("x"));

        service.signIn(EMAIL, "right", IP);
        assertThat(output).contains("event=sign-in outcome=success account=" + ID);

        for (int i = 0; i < 5; i++) {
            assertThat(catchThrowable(() -> service.signIn(EMAIL, "wrong", IP))).isNotNull();
        }
        assertThat(output.getOut().split("event=sign-in outcome=refused", -1)).hasSize(6);

        assertThat(catchThrowable(() -> service.signIn(EMAIL, "right", IP))).isInstanceOf(SignInLockedException.class);
        assertThat(output).contains("event=sign-in outcome=blocked");

        // The eighth attempt from this network, then one too many.
        assertThat(catchThrowable(() -> service.signIn("b@example.com", "x", IP)))
                .isNotNull();
        assertThat(catchThrowable(() -> service.signIn("c@example.com", "x", IP)))
                .isInstanceOf(RateLimitedException.class);
        assertThat(output).contains("event=sign-in outcome=over-limit");
        assertThat(output).doesNotContain("example.com").doesNotContain(IP);
    }
}
