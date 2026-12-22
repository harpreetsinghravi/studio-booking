package com.example.studiobooking.accounts.dto;

import org.jspecify.annotations.Nullable;

/**
 * What the locked rows say when a class is given a teacher (FR-56).
 *
 * @param callerIsStaff whether the caller is still Active staff
 * @param teacherName the teacher's name, or null if the id is not an Active staff account
 */
public record TeacherAssignment(
        boolean callerIsStaff, @Nullable String teacherName) {

    @Override
    public String toString() {
        return "TeacherAssignment[callerIsStaff=" + callerIsStaff + ", teacherFound=" + (teacherName != null) + "]";
    }
}
