package com.example.studiobooking.common.web;

import com.example.studiobooking.common.error.RequestValidationException;

/** The one check every paged list needs beyond the bounds on its parameters (contract parameter Page). */
public final class PageBounds {

    private PageBounds() {}

    /** The database offset is a 32-bit number: a page beyond it would be a server error, so it answers 400. */
    public static void requireReachable(int page, int size) {
        if ((long) page * size > Integer.MAX_VALUE) {
            throw new RequestValidationException("page", "range", "There is no such page");
        }
    }
}
