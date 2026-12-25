package com.example.studiobooking.classes;

import java.util.UUID;

/**
 * A class id from an address arrives as text: one that isn't a UUID is a class that does not exist (AC-10.3), not a
 * bad request, and the contract lists no 400 for it.
 */
public final class ClassIds {

    private ClassIds() {}

    public static UUID parse(String classId) {
        try {
            return UUID.fromString(classId);
        } catch (IllegalArgumentException e) {
            throw ClassCatalogue.notFound();
        }
    }
}
