package com.example.studiobooking.accounts;

/** A link token and the account it belongs to, read together. */
record LinkedAccount(AccountToken token, Account account) {}
