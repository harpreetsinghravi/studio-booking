package com.example.studiobooking.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;

class ClosureStartupTest {

    @Test
    @DisplayName("ADR-006 a database error while the closure log is checked does not stop a normal start")
    void should_startWhenTheCheckFails() {
        var properties = new ClosureLogProperties("unused", false);
        var closureLog = mock(ClosureLog.class);
        var records = mock(ClosureRecords.class);
        var export = mock(ClosureExport.class);
        var closure = mock(AccountClosure.class);
        when(records.exportedIds(any())).thenThrow(new QueryTimeoutException("slow"));
        var retention = mock(com.example.studiobooking.accounts.AccountRetention.class);
        var startup = new ClosureStartup(
                properties, closureLog, records, export, closure, retention, java.time.Clock.systemUTC());

        startup.start();

        assertThat(startup.isRunning()).isTrue();
        verify(export).exportPending();
        verify(closure, never()).replay(any(), any(), any());
        verify(retention, never()).clearAllWarnings();
    }
}
