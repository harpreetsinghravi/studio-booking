package com.example.studiobooking.classes;

import com.example.studiobooking.common.web.WholeUuid;
import java.util.UUID;

/**
 * A class id from an address arrives as text: one that isn't a UUID is a class that does not exist (AC-10.3), not a
 * bad request, and the contract lists no 400 for it.
 */
public final class ClassIds {

    private ClassIds() {}

    public static UUID parse(String classId) {
        return WholeUuid.parse(classId).orElseThrow(ClassCatalogue::notFound);
    }
}
