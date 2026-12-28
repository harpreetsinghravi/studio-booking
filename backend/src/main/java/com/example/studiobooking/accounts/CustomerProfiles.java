package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.CurrentActor;
import java.util.Objects;
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** A customer's own details (FR-23). No method takes an account id: it is the signed-in one (AC-25.3). */
@Service
@PreAuthorize("hasRole('CUSTOMER')")
class CustomerProfiles {

    private final AccountRepository accounts;

    CustomerProfiles(AccountRepository accounts) {
        this.accounts = accounts;
    }

    @Transactional(readOnly = true)
    public MyProfile own() {
        return accounts.findById(CurrentActor.id()).map(MyProfile::of).orElseThrow(SessionEndedException::new);
    }

    /**
     * Under the row lock, so that a closure finishing meanwhile is seen as an ended session, not as somebody else's
     * edit. A row that stays locked answers 503 {@code busy}, not rerun (ADR-001 §3).
     */
    @Transactional
    public MyProfile correct(long version, String name, @Nullable String phone) {
        var account = accounts.findForUpdate(CurrentActor.id()).orElseThrow(SessionEndedException::new);
        if (!Objects.equals(account.getVersion(), version)) {
            throw new PreconditionFailedException();
        }
        account.correctDetails(name, phone);
        return MyProfile.of(accounts.saveAndFlush(account));
    }
}
