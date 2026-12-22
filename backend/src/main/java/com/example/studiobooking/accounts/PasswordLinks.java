package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.BusinessRuleException;
import java.time.Clock;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Emailed-link checks and the set-password flow (FR-75; reset joins in 0b). Public endpoints: the token is the
 * credential. Unknown tokens are INVALID, never "not found" (ADR-004 §3).
 */
@Service
@Transactional
class PasswordLinks {

    private final AccountTokens tokens;
    private final AccountRepository accounts;
    private final PasswordPolicy passwordPolicy;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    PasswordLinks(
            AccountTokens tokens,
            AccountRepository accounts,
            PasswordPolicy passwordPolicy,
            PasswordEncoder passwordEncoder,
            Clock clock) {
        this.tokens = tokens;
        this.accounts = accounts;
        this.passwordPolicy = passwordPolicy;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    LinkCheckResponse check(String token) {
        return tokens.find(token)
                .map(found ->
                        new LinkCheckResponse(found.stateAt(clock.instant()), found.getPurpose(), found.getExpiresAt()))
                .orElseGet(LinkCheckResponse::invalid);
    }

    /**
     * Sets the password through a SET_PASSWORD link: the Invited account becomes Active and the link is used up. The
     * token row is locked first, so two requests with one link can't both win: the second sees it used (422
     * {@code link-used}). A password that breaks the policy is refused without using up the link.
     */
    void setPassword(String token, String newPassword) {
        var link = tokens.findForUpdate(token).orElseThrow(() -> linkProblem(LinkState.INVALID));
        var now = clock.instant();
        var state = link.stateAt(now);
        if (state != LinkState.VALID) {
            throw linkProblem(state);
        }
        if (link.getPurpose() != LinkPurpose.SET_PASSWORD) {
            // Reset and confirmation links have their own endpoints and rules (later increments).
            throw linkProblem(LinkState.INVALID);
        }
        var account = accounts.findById(link.getAccountId()).orElseThrow(() -> linkProblem(LinkState.INVALID));
        if (account.getStatus() != AccountStatus.INVITED) {
            // Deactivated or already set up: an old invitation can never activate it.
            throw linkProblem(LinkState.INVALID);
        }
        passwordPolicy.check("newPassword", newPassword);
        account.activateWithPassword(passwordEncoder.encode(newPassword));
        link.consume(now);
    }

    static BusinessRuleException linkProblem(LinkState state) {
        return switch (state) {
            case EXPIRED -> new BusinessRuleException("link-expired", "This link has expired.");
            case USED -> new BusinessRuleException("link-used", "This link no longer works. It can only be used once.");
            case SUPERSEDED ->
                new BusinessRuleException(
                        "link-superseded", "This link was replaced by a newer one. Use the newest email.");
            case INVALID, VALID -> new BusinessRuleException("link-invalid", "This link is not valid.");
        };
    }
}
