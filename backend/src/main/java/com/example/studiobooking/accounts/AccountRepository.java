package com.example.studiobooking.accounts;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Package-private: other modules go through {@link AccountCredentials} and {@link StaffAccountStore}. */
interface AccountRepository extends JpaRepository<Account, UUID>, JpaSpecificationExecutor<Account> {

    Optional<Account> findByEmail(String email);

    boolean existsByEmail(String email);

    /** Staff only: a customer id never matches (FR-90). */
    Optional<Account> findByIdAndRoleIn(UUID id, Collection<Role> roles);

    boolean existsByRoleAndStatus(Role role, AccountStatus status);

    List<Account> findByRoleAndStatusAndCreatedBy(Role role, AccountStatus status, UUID createdBy);

    /**
     * Activity data (RULE-17), written without touching the row's version: two sign-ins of one account at the same
     * moment (two browsers, a test run) must both succeed, not fail as a stale edit.
     */
    @Modifying(clearAutomatically = true)
    @Query("update Account a set a.lastSignInAt = :now where a.id = :id")
    int recordSignIn(@Param("id") UUID id, @Param("now") Instant now);

    /** Same reasoning: an encoder upgrade at sign-in is not a user edit. */
    @Modifying(clearAutomatically = true)
    @Query("update Account a set a.passwordHash = :hash where a.id = :id")
    int replacePasswordHash(@Param("id") UUID id, @Param("hash") String hash);
}
