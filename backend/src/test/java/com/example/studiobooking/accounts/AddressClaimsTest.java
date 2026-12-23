package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.example.studiobooking.notifications.Notifications;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.transaction.PlatformTransactionManager;

/** ADR-004 §9: the judgement of a holder that changes between two looks, and the single rerun. */
class AddressClaimsTest {

    private static final String EMAIL = "eve@example.com";

    private final AccountRepository accounts = mock(AccountRepository.class);
    private final AddressClaims claims = new AddressClaims(
            accounts,
            mock(Notifications.class),
            mock(ApplicationEventPublisher.class),
            mock(PlatformTransactionManager.class));

    /** The two looks at the holder, with a lock in between that finds no unfinished sign-up. */
    private void statuses(Optional<AccountStatus> first, Optional<AccountStatus> second) {
        when(accounts.findStatusByEmail(EMAIL)).thenReturn(first).thenReturn(second);
        when(accounts.lockUnconfirmed(EMAIL)).thenReturn(Optional.empty());
    }

    @Test
    @DisplayName("ADR-004 §9 a sign-up activated while we waited is taken; a removed one is free")
    void should_readAgainWhenTheLockFindsNothing() {
        statuses(Optional.of(AccountStatus.UNCONFIRMED), Optional.of(AccountStatus.ACTIVE));
        assertThat(claims.judge(EMAIL)).isInstanceOf(AddressClaims.Holder.Taken.class);

        statuses(Optional.of(AccountStatus.UNCONFIRMED), Optional.empty());
        assertThat(claims.judge(EMAIL)).isInstanceOf(AddressClaims.Holder.Free.class);

        statuses(Optional.of(AccountStatus.UNCONFIRMED), Optional.of(AccountStatus.UNCONFIRMED));
        assertThatThrownBy(() -> claims.judge(EMAIL)).isInstanceOf(AddressClaims.LostRace.class);
    }

    @Test
    @DisplayName("ADR-004 §9 a command that loses the race runs once more; twice is busy; other errors aren't rerun")
    void should_rerunOnce() {
        var runs = new AtomicInteger();
        assertThat(claims.write(() -> {
                    if (runs.incrementAndGet() == 1) {
                        throw new AddressClaims.LostRace();
                    }
                    return "done";
                }))
                .isEqualTo("done");
        assertThat(runs).hasValue(2);

        runs.set(0);
        assertThatThrownBy(() -> claims.write(() -> {
                    runs.incrementAndGet();
                    throw new AddressClaims.LostRace();
                }))
                .isInstanceOf(CannotAcquireLockException.class);
        assertThat(runs).hasValue(2);

        runs.set(0);
        assertThatThrownBy(() -> claims.write(() -> {
                    runs.incrementAndGet();
                    throw new IllegalStateException("something else");
                }))
                .isInstanceOf(IllegalStateException.class);
        assertThat(runs).hasValue(1);
    }
}
