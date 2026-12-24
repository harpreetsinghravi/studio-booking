package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountStatus;

/** Contract schema SignUpResponse. No id: it would tell a new sign-up from a repeated one. */
record SignUpResponse(AccountStatus status) {}
