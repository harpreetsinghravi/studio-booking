package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.PasswordSetByLink;
import com.example.studiobooking.accounts.UnconfirmedAccountRemoved;
import com.example.studiobooking.common.security.SecurityLog;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

/** Security log lines for what the accounts module did, written once it is committed. Account ids only (NFR-16). */
@Component
class AccountEventsLog {

    @TransactionalEventListener
    void onPasswordSetByLink(PasswordSetByLink event) {
        var link = switch (event.purpose()) {
            case CONFIRM_EMAIL -> "sign-up";
            case RESET_PASSWORD -> "reset";
            case SET_PASSWORD -> "staff";
            case CHANGE_EMAIL -> "change-email";
        };
        SecurityLog.success("password-set-by-" + link + "-link", event.accountId());
    }

    @TransactionalEventListener
    void onUnconfirmedAccountRemoved(UnconfirmedAccountRemoved event) {
        SecurityLog.success("unconfirmed-account-removed", event.accountId());
    }
}
