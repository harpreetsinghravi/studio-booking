package com.example.studiobooking.auth;

import com.example.studiobooking.accounts.AccountStatus;
import java.util.UUID;

/** Contract schema SignUpResponse. */
record SignUpResponse(UUID id, AccountStatus status) {}
