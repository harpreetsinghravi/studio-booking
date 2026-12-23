package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.BusinessRuleException;
import java.time.Clock;
import java.util.Objects;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Emailed-link checks and the set-password flow (FR-75, FR-21). Public endpoints: the token is the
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
    private final ApplicationEventPublisher events;

    PasswordLinks(
            AccountTokens tokens,
            AccountRepository accounts,
            PasswordPolicy passwordPolicy,
            PasswordEncoder passwordEncoder,
            Clock clock,
            ApplicationEventPublisher events) {
        this.tokens = tokens;
        this.accounts = accounts;
        this.passwordPolicy = passwordPolicy;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.events = events;
    }

    /** A link that can no longer do anything for its account answers INVALID, whatever became of the token. */
    @Transactional(readOnly = true)
    LinkCheckResponse check(String token) {
        var now = clock.instant();
        return tokens.find(token)
                .flatMap(found -> accounts.findById(found.getAccountId())
                        .filter(account -> !isDead(account, found.getPurpose(), found.stateAt(now)))
                        .map(account ->
                                new LinkCheckResponse(found.stateAt(now), found.getPurpose(), found.getExpiresAt())))
                .orElseGet(LinkCheckResponse::invalid);
    }

    /**
     * Sets the password through an emailed link and uses the link up. SET_PASSWORD activates an Invited staff
     * account (FR-75); RESET_PASSWORD replaces an Active account's password and ends all its sessions (FR-21).
     *
     * <p>The account row is locked first and the token row second, the order deactivation uses too, so the two can't
     * deadlock. Two requests with one link are serialised: the second sees it used (422 {@code link-used}). A
     * password that breaks the policy is refused without using up the link.
     */
    void setPassword(String token, String newPassword) {
        var account = tokens.accountIdOf(token)
                .flatMap(accounts::findForUpdate)
                .orElseThrow(() -> linkProblem(LinkState.INVALID));
        var link = tokens.findForUpdate(token).orElseThrow(() -> linkProblem(LinkState.INVALID));
        var now = clock.instant();
        var state = link.stateAt(now);
        // Before the token's own state: "a newer link was sent" would be untrue for a deactivated account.
        if (isDead(account, link.getPurpose(), state)) {
            throw linkProblem(LinkState.INVALID);
        }
        if (state != LinkState.VALID) {
            throw linkProblem(state);
        }
        if (link.getPurpose() != LinkPurpose.SET_PASSWORD && link.getPurpose() != LinkPurpose.RESET_PASSWORD) {
            throw linkProblem(LinkState.INVALID);
        }
        passwordPolicy.check("newPassword", newPassword);
        var hash = passwordEncoder.encode(newPassword);
        if (link.getPurpose() == LinkPurpose.SET_PASSWORD) {
            account.activateWithPassword(hash);
        } else {
            account.resetPassword(hash);
        }
        link.consume(now);
        events.publishEvent(new PasswordSetByLink(Objects.requireNonNull(account.getEmail())));
    }

    /**
     * True if no newer link could help: the account is deactivated, or the link is still unused but the account's
     * status no longer fits its purpose (an invitation never activates an account that moved on). Confirmation
     * links have their own rules ({@link EmailConfirmations}).
     */
    private static boolean isDead(Account account, LinkPurpose purpose, LinkState state) {
        if (account.getStatus() == AccountStatus.DEACTIVATED) {
            return true;
        }
        return state == LinkState.VALID
                && switch (purpose) {
                    case SET_PASSWORD -> account.getStatus() != AccountStatus.INVITED;
                    case RESET_PASSWORD -> account.getStatus() != AccountStatus.ACTIVE;
                    case CONFIRM_EMAIL, CHANGE_EMAIL -> false;
                };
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
