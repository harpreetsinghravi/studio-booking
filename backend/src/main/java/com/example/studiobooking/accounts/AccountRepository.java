package com.example.studiobooking.accounts;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Package-private: other modules go through {@link AccountCredentials} and {@link StaffAccountStore}.
 *
 * <p><b>Lock order</b>, for every transaction that locks an account row (classes come before accounts, ADR-001 §2):
 *
 * <ol>
 *   <li>account rows first: the caller's own (or all the staff rows it needs, in <b>one statement that locks them in
 *       ascending id order</b>, {@link #lockAdminsAndStaff}), then at most the <b>Unconfirmed</b> holder of an address
 *       it wants to take ({@link #lockUnconfirmed}), never an Active or staff one. Whoever holds an Unconfirmed row
 *       asks for no further account lock, so these can't form a cycle (ADR-004 §9). One exception: the start-up
 *       invitation locks the holder of its address whatever its status, together with the Invited admins, in one
 *       statement ({@link #lockForFirstAdmin});
 *   <li>then that account's link tokens ({@code account_tokens});
 *   <li>then outbox rows.
 * </ol>
 *
 * Sign-up, role change and deactivation, invitation, set password, password reset, the start-up invitation and class
 * creation (which takes no class lock: the class does not exist yet) all follow it.
 */
interface AccountRepository extends JpaRepository<Account, UUID>, JpaSpecificationExecutor<Account> {

    Optional<Account> findByEmail(String email);

    /** Who holds the address, read without a lock and as a plain value, so nothing stale is kept (ADR-004 §9). */
    @Query("select a.status from Account a where a.email = :email")
    Optional<AccountStatus> findStatusByEmail(@Param("email") String email);

    /**
     * Locks the holder of the address only if it is an unfinished sign-up. After a wait PostgreSQL checks that
     * condition again on the row as the other transaction left it.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select a from Account a
            where a.email = :email and a.status = com.example.studiobooking.accounts.AccountStatus.UNCONFIRMED""")
    Optional<Account> lockUnconfirmed(@Param("email") String email);

    /** Staff only: a customer id never matches (FR-90). */
    Optional<Account> findByIdAndRoleIn(UUID id, Collection<Role> roles);

    boolean existsByRoleAndStatus(Role role, AccountStatus status);

    /** The teacher picker: served by ix_accounts_role_status_name. */
    List<Account> findTop100ByRoleInAndStatusOrderByNameAscIdAsc(Collection<Role> roles, AccountStatus status);

    List<Account> findByIdInAndRoleIn(Collection<UUID> ids, Collection<Role> roles);

    /** Locks these staff rows in one statement, in id order. A customer id locks nothing. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select a from Account a
            where a.id in :ids and a.role <> com.example.studiobooking.accounts.Role.CUSTOMER
            order by a.id""")
    List<Account> lockStaff(@Param("ids") Collection<UUID> ids);

    /** Row lock. Every change to an account takes it before touching the account's links (the lock order above). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Account a where a.id = :id")
    Optional<Account> findForUpdate(@Param("id") UUID id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Account a where a.email = :email")
    Optional<Account> findByEmailForUpdate(@Param("email") String email);

    /**
     * Locks every Active admin and the staff account with this id, in one statement and in id order, so two callers
     * can't deadlock (RULE-20). A customer id locks nothing. A caller that had to wait sees each row as the other
     * transaction left it, and only the rows that still match.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select a from Account a
            where (a.role = com.example.studiobooking.accounts.Role.ADMIN
                    and a.status = com.example.studiobooking.accounts.AccountStatus.ACTIVE)
               or (a.id = :id and a.role <> com.example.studiobooking.accounts.Role.CUSTOMER)
            order by a.id""")
    List<Account> lockAdminsAndStaff(@Param("id") UUID id);

    /**
     * Locks, in id order, the account that has this address and every Invited admin that {@code createdBy} created:
     * the rows the start-up invitation may change (FR-73).
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            select a from Account a
            where a.email = :email
               or (a.role = com.example.studiobooking.accounts.Role.ADMIN
                    and a.status = com.example.studiobooking.accounts.AccountStatus.INVITED
                    and a.createdBy = :createdBy)
            order by a.id""")
    List<Account> lockForFirstAdmin(@Param("email") String email, @Param("createdBy") UUID createdBy);

    /**
     * Activity data (RULE-17), written without touching the row's version: two sign-ins of one account at the same
     * moment (two browsers, a test run) must both succeed, not fail as a stale edit.
     */
    @Modifying(clearAutomatically = true)
    @Query("update Account a set a.lastSignInAt = :now where a.id = :id")
    int recordSignIn(@Param("id") UUID id, @Param("now") Instant now);

    /**
     * The activity of a booking (FR-30, FR-96), which also clears a pending inactivity deletion. It matches an Active
     * customer only; it waits for a transaction that holds the row (a closure) and then checks that again (ADR-001 §2).
     */
    @Modifying
    @Query("""
            update Account a set a.lastBookingAt = :now, a.inactivityWarnedAt = null, a.deletionDueAt = null
            where a.id = :id and a.role = com.example.studiobooking.accounts.Role.CUSTOMER
                and a.status = com.example.studiobooking.accounts.AccountStatus.ACTIVE""")
    int recordBooking(@Param("id") UUID id, @Param("now") Instant now);

    /**
     * Holds an Active customer's row, so that nothing closes the account beside an insert that names it. Empty for any
     * other account. Records no activity: joining a waitlist is none (RULE-17).
     */
    @Query(
            value = "select id from accounts where id = :id and role = 'CUSTOMER' and status = 'ACTIVE'"
                    + " for no key update",
            nativeQuery = true)
    Optional<UUID> lockActiveCustomer(@Param("id") UUID id);

    /** As {@link #lockActiveCustomer}, for several: PostgreSQL locks the rows in the order it returns them. */
    @Query(
            value = "select id from accounts where id in (:ids) and role = 'CUSTOMER' and status = 'ACTIVE'"
                    + " order by id for no key update",
            nativeQuery = true)
    List<UUID> lockActiveCustomers(@Param("ids") Collection<UUID> ids);

    /** Contact details of the customers among these accounts, in one statement. Staff rows never match. */
    @Query("""
            select new com.example.studiobooking.accounts.CustomerContact(a.id, a.name, a.email, a.phone)
            from Account a
            where a.id in :ids and a.role = com.example.studiobooking.accounts.Role.CUSTOMER""")
    List<CustomerContact> findContacts(@Param("ids") Collection<UUID> ids);

    /** Where to write to a customer, as plain values. */
    @Query("""
            select new com.example.studiobooking.accounts.CustomerContact(a.id, a.name, a.email, a.phone)
            from Account a
            where a.id = :id""")
    Optional<CustomerContact> findContact(@Param("id") UUID id);

    /** Same reasoning: an encoder upgrade at sign-in is not a user edit. */
    @Modifying(clearAutomatically = true)
    @Query("update Account a set a.passwordHash = :hash where a.id = :id and a.passwordHash = :previous")
    int replacePasswordHash(@Param("id") UUID id, @Param("previous") String previous, @Param("hash") String hash);
}
