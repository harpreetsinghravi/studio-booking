package com.example.studiobooking.privacy;

import com.example.studiobooking.accounts.CustomerAccounts;
import com.example.studiobooking.booking.BookingRecords;
import com.example.studiobooking.common.error.SessionEndedException;
import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.security.CurrentActor;
import java.time.Clock;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** What a customer may do with their own data. No method takes an account id (AC-36.3, AC-37.5). */
@Service
@PreAuthorize("hasRole('CUSTOMER')")
class OwnData {

    private final CustomerAccounts accounts;
    private final BookingRecords records;
    private final PasswordReentry passwords;
    private final AccountClosure closure;
    private final Clock clock;

    OwnData(
            CustomerAccounts accounts,
            BookingRecords records,
            PasswordReentry passwords,
            AccountClosure closure,
            Clock clock) {
        this.accounts = accounts;
        this.records = records;
        this.passwords = passwords;
        this.closure = closure;
        this.clock = clock;
    }

    /** One snapshot, so that the parts of the file agree with each other. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public MyDataExport export() {
        var id = CurrentActor.id();
        var now = clock.instant();
        var account = accounts.details(id).orElseThrow(SessionEndedException::new);
        var held = records.of(id, now);
        return new MyDataExport(now, account, held.bookings(), held.waitlistEntries(), held.marks());
    }

    /** Not transactional: the password is checked first, outside the locks, and the closure runs its own. */
    public void close(AppUserPrincipal principal, String password, String clientAddress) {
        passwords.require(principal.id(), password, clientAddress);
        closure.close(principal.id(), ClosureReason.CUSTOMER, principal.sessionEpoch());
    }
}
