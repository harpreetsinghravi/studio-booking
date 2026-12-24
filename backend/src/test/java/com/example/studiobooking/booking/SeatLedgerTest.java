package com.example.studiobooking.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.classes.ClassSeatSnapshot;
import com.example.studiobooking.classes.ClassStatus;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class SeatLedgerTest {

    private static SeatLedger ledger(int capacity, int confirmed) {
        return new SeatLedger(new ClassSeatSnapshot(
                UUID.randomUUID(), capacity, confirmed, 0, ClassStatus.SCHEDULED, Instant.EPOCH, null));
    }

    @Test
    @DisplayName("ADR-001 free seats are the capacity less the confirmed count read under the lock")
    void should_countFromTheSnapshot() {
        assertThat(ledger(6, 0).free()).isEqualTo(6);
        assertThat(ledger(6, 5).free()).isOne();
        assertThat(ledger(6, 6).free()).isZero();
    }

    @Test
    @DisplayName("ADR-001 seats this command released or added count at once")
    void should_countItsOwnChanges() {
        var ledger = ledger(6, 6);

        ledger.release();
        ledger.release();
        assertThat(ledger.free()).isEqualTo(2);
        ledger.add();
        assertThat(ledger.free()).isOne();
        ledger.add();
        assertThat(ledger.free()).isZero();
    }

    @Test
    @DisplayName("FR-61 a changed capacity is used with the same count, and free seats are never negative")
    void should_useTheNewCapacity() {
        var ledger = ledger(8, 8);

        assertThat(ledger.free(10)).isEqualTo(2);
        ledger.add();
        assertThat(ledger.free(10)).isOne();
        assertThat(ledger.free(7)).isZero();
    }
}
