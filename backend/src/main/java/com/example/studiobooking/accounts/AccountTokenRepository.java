package com.example.studiobooking.accounts;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface AccountTokenRepository extends JpaRepository<AccountToken, UUID> {

    Optional<AccountToken> findByTokenHash(byte[] tokenHash);

    /** One query for both, so a link can't be shown with an address its account got in between (ADR-004 §3). */
    @Query("""

            select new com.example.studiobooking.accounts.LinkedAccount(t, a)
            from AccountToken t join Account a on a.id = t.accountId
            where t.tokenHash = :tokenHash""")
    Optional<LinkedAccount> findWithAccount(@Param("tokenHash") byte[] tokenHash);

    /** Row lock: two requests with one link are serialised, so exactly one can use it (TokenSingleUseConcurrencyIT). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from AccountToken t where t.tokenHash = :tokenHash")
    Optional<AccountToken> findByTokenHashForUpdate(@Param("tokenHash") byte[] tokenHash);

    /** The id only, so nothing is loaded before the account and then the token are locked. */
    @Query("select t.accountId from AccountToken t where t.tokenHash = :tokenHash")
    Optional<UUID> findAccountIdByTokenHash(@Param("tokenHash") byte[] tokenHash);

    @Query("""
            select t.newEmail from AccountToken t
            where t.accountId = :accountId and t.purpose = com.example.studiobooking.accounts.LinkPurpose.CHANGE_EMAIL
              and t.consumedAt is null and t.supersededAt is null and t.expiresAt > :now""")
    List<String> findPendingEmail(@Param("accountId") UUID accountId, @Param("now") Instant now);

    /** Deactivation ends every open link of the account, whatever its purpose. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
            update versioned AccountToken t set t.supersededAt = :now, t.updatedAt = :now, t.updatedBy = :actor
            where t.accountId = :accountId and t.consumedAt is null and t.supersededAt is null""")
    int supersedeAllOpen(@Param("accountId") UUID accountId, @Param("now") Instant now, @Param("actor") UUID actor);

    /** Issuing a new link ends the open ones of the same purpose for that account (FR-14, ASSUMPTION-21). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
            update versioned AccountToken t set t.supersededAt = :now, t.updatedAt = :now, t.updatedBy = :actor
            where t.accountId = :accountId and t.purpose = :purpose
              and t.consumedAt is null and t.supersededAt is null""")
    int supersedeOpen(
            @Param("accountId") UUID accountId,
            @Param("purpose") LinkPurpose purpose,
            @Param("now") Instant now,
            @Param("actor") UUID actor);
}
