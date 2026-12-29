package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.BusinessRuleException;
import java.time.Clock;
import java.time.Instant;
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

    /**
     * A link that can no longer do anything for its account answers INVALID, whatever became of the token. A valid one
     * names the account's address: it was sent there, and its holder can already set the password.
     */
    @Transactional(readOnly = true)
    LinkCheckResponse check(String token) {
        var now = clock.instant();
        var found = tokens.findWithAccount(token).orElse(null);
        if (found == null) {
            return LinkCheckResponse.invalid();
        }
        var link = found.token();
        var account = found.account();
        var state = stateOf(account, link, now);
        if (isDead(account, link.getPurpose(), state)) {
            return LinkCheckResponse.invalid();
        }
        var setsPassword = link.getPurpose() != LinkPurpose.CHANGE_EMAIL;
        return new LinkCheckResponse(
                state,
                link.getPurpose(),
                link.getExpiresAt(),
                state == LinkState.VALID && setsPassword ? account.getEmail() : null);
    }

    /**
     * Sets the password through an emailed link and uses the link up. CONFIRM_EMAIL gives a new customer the first
     * password and makes the account Active (FR-12); SET_PASSWORD activates an Invited staff account (FR-75);
     * RESET_PASSWORD replaces an Active account's password and ends all its sessions (FR-21).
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
        var state = stateOf(account, link, now);
        // Before the token's own state: "a newer link was sent" would be untrue for a deactivated account.
        if (isDead(account, link.getPurpose(), state)) {
            throw linkProblem(LinkState.INVALID);
        }
        if (state != LinkState.VALID) {
            throw linkProblem(state);
        }
        if (link.getPurpose() == LinkPurpose.CHANGE_EMAIL) {
            throw linkProblem(LinkState.INVALID);
        }
        passwordPolicy.check("newPassword", newPassword);
        var hash = passwordEncoder.encode(newPassword);
        switch (link.getPurpose()) {
            case CONFIRM_EMAIL -> account.activateCustomer(hash, now);
            case SET_PASSWORD -> account.activateWithPassword(hash);
            case RESET_PASSWORD -> account.resetPassword(hash);
            case CHANGE_EMAIL -> throw new IllegalStateException("A change of address sets no password");
        }
        link.consume(now);
        if (link.getPurpose() == LinkPurpose.RESET_PASSWORD) {
            // A change of address that somebody else started can't be confirmed any more (FR-21, AC-34.5).
            tokens.supersedeOpen(account.requireId(), LinkPurpose.CHANGE_EMAIL);
        }
        events.publishEvent(new PasswordSetByLink(
                account.requireId(), Objects.requireNonNull(account.getEmail()), link.getPurpose()));
    }

    /** Every sign-up link of a finished account says "used": the account is ready, whichever link this is (AC-16.4). */
    private static LinkState stateOf(Account account, AccountToken link, Instant now) {
        return link.getPurpose() == LinkPurpose.CONFIRM_EMAIL && account.getStatus() == AccountStatus.ACTIVE
                ? LinkState.USED
                : link.stateAt(now);
    }

    /**
     * True if no newer link could help: the account is deactivated, or the link is still unused but the account's
     * status no longer fits its purpose (an invitation never activates an account that moved on).
     */
    private static boolean isDead(Account account, LinkPurpose purpose, LinkState state) {
        if (account.getStatus() == AccountStatus.DEACTIVATED) {
            return true;
        }
        return state == LinkState.VALID
                && switch (purpose) {
                    case CONFIRM_EMAIL -> account.getStatus() != AccountStatus.UNCONFIRMED;
                    case SET_PASSWORD -> account.getStatus() != AccountStatus.INVITED;
                    case RESET_PASSWORD -> account.getStatus() != AccountStatus.ACTIVE;
                    case CHANGE_EMAIL -> false;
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
