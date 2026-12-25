package com.example.studiobooking.staff;

import com.example.studiobooking.common.error.ProblemException;
import java.util.Map;
import org.springframework.http.HttpStatus;

/** 422 {@code teaches-upcoming-classes} with {@code upcomingClassCount} (FR-78, AC-04.3). */
class TeachesUpcomingClassesException extends ProblemException {

    private final long upcomingClassCount;

    TeachesUpcomingClassesException(String staffName, long upcomingClassCount) {
        super(HttpStatus.UNPROCESSABLE_CONTENT, "teaches-upcoming-classes", message(staffName, upcomingClassCount));
        this.upcomingClassCount = upcomingClassCount;
    }

    private static String message(String staffName, long count) {
        // 3b: interim text, no class can be cancelled yet. Restore "Reassign or cancel it first." / "... them first."
        // (AC-04.3).
        return staffName.strip() + " teaches " + count + " upcoming " + (count == 1 ? "class" : "classes")
                + ". Reassign " + (count == 1 ? "it" : "them") + " first.";
    }

    @Override
    public Map<String, Object> extensions() {
        return Map.of("upcomingClassCount", upcomingClassCount);
    }
}
