package com.example.studiobooking.accounts.dto;

/**
 * A staff account locked for an administrative change, with what RULE-20 needs to know. Every Active admin row is
 * locked along with it until the caller's transaction ends.
 *
 * @param onlyActiveAdmin the account is the one Active admin: it may not be demoted or deactivated
 * @param actorIsActiveAdmin the caller is still an Active admin now that the rows are locked
 */
public record LockedStaffAccount(StaffAccountView account, boolean onlyActiveAdmin, boolean actorIsActiveAdmin) {}
