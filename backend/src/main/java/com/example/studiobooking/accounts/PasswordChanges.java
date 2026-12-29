package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A signed-in user's new password (FR-25). Whoever asks has checked the current one. No method takes an account id: it
 * is the signed-in one (AC-35.3).
 */
@Service
@PreAuthorize("isAuthenticated()")
public class PasswordChanges {

    private final AccountRepository accounts;
    private final AccountTokens tokens;
    private final PasswordPolicy policy;
    private final PasswordEncoder encoder;

    PasswordChanges(AccountRepository accounts, AccountTokens tokens, PasswordPolicy policy, PasswordEncoder encoder) {
        this.accounts = accounts;
        this.tokens = tokens;
        this.policy = policy;
        this.encoder = encoder;
    }

    /** 400 for {@code newPassword} when it breaks the policy, before a try at the current one is spent. */
    public void requireAcceptable(String newPassword) {
        policy.check("newPassword", newPassword);
    }

    /**
     * Stores it, ends every session signed in so far and cancels a pending change of address and open reset links.
     *
     * <p>The session's epoch is compared under the row lock: a password changed or reset since this request was let in
     * has ended its session, and it changes nothing.
     *
     * @param sessionEpoch of the session that asks
     * @return the new epoch, for the session that goes on
     */
    @Transactional
    public int change(int sessionEpoch, String newPassword) {
        policy.check("newPassword", newPassword);
        var hash = encoder.encode(newPassword);
        var id = CurrentActor.id();
        var account = accounts.findForUpdate(id)
                .filter(found -> found.maySignIn() && found.getSessionEpoch() == sessionEpoch)
                .orElseThrow(SessionEndedException::new);
        account.resetPassword(hash);
        var epoch = account.getSessionEpoch();
        accounts.saveAndFlush(account);
        tokens.supersedeOpen(id, LinkPurpose.CHANGE_EMAIL);
        tokens.supersedeOpen(id, LinkPurpose.RESET_PASSWORD);
        SecurityLog.changed("password-changed", id);
        return epoch;
    }
}
