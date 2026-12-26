package com.example.studiobooking.common.web;

/** The request header of ADR-009, read by the filter in {@code auth} and declared on each operation that needs it. */
public final class OwnAccountHeader {

    public static final String NAME = "X-Account-Id";

    public static final String DESCRIPTION =
            "CurrentUser.id of the person the form, list or dialog was loaded for. Only compared with the account of the"
                    + " session (ADR-009).";

    private OwnAccountHeader() {}
}
