package com.example.studiobooking.privacy;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** The table account_closures. No "who" columns are filled: the only person involved is the one being removed. */
@Repository
class ClosureRecords {

    record Closure(UUID accountId, Instant closedAt) {}

    private final JdbcClient jdbc;
    private final Clock clock;

    ClosureRecords(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** In the closing transaction. A closure that is replayed is in the log already. */
    @Transactional(propagation = Propagation.MANDATORY)
    void add(UUID accountId, Instant closedAt, ClosureReason reason, @Nullable Instant exportedAt) {
        var now = ts(clock.instant());
        jdbc.sql("""
                        insert into account_closures
                            (id, account_id, closed_at, reason, exported_at, created_at, updated_at)
                        values (uuidv7(), :account, :closedAt, :reason, :exportedAt, :now, :now)
                        on conflict (account_id) do nothing""")
                .param("account", accountId)
                .param("closedAt", ts(closedAt))
                .param("reason", reason.name())
                .param("exportedAt", exportedAt == null ? null : ts(exportedAt), java.sql.Types.TIMESTAMP_WITH_TIMEZONE)
                .param("now", now)
                .update();
    }

    @Transactional(readOnly = true)
    List<Closure> notExported() {
        return jdbc.sql("""
                        select account_id, closed_at from account_closures
                        where exported_at is null order by closed_at, account_id""")
                .query((row, index) -> new Closure(
                        row.getObject("account_id", UUID.class),
                        row.getObject("closed_at", OffsetDateTime.class).toInstant()))
                .list();
    }

    /** The accounts whose closure was written to the log, as far as this database knows. */
    @Transactional(readOnly = true)
    List<UUID> exportedIds() {
        return jdbc.sql("select account_id from account_closures where exported_at is not null")
                .query(UUID.class)
                .list();
    }

    @Transactional
    void exported(UUID accountId) {
        var now = ts(clock.instant());
        jdbc.sql("update account_closures set exported_at = :now, updated_at = :now where account_id = :account")
                .param("now", now)
                .param("account", accountId)
                .update();
    }

    private static OffsetDateTime ts(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
