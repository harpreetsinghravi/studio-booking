package com.example.studiobooking.accounts;

/** Contract LinkState: what the holder of an emailed link can do with it. */
enum LinkState {
    VALID,
    EXPIRED,
    USED,
    SUPERSEDED,
    INVALID
}
