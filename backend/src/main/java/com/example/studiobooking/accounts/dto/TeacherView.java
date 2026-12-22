package com.example.studiobooking.accounts.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;

/** Contract schema TeacherOption: an Active staff member who can teach a class. No address (FR-56). */
@Schema(name = "TeacherOption")
public record TeacherView(UUID id, String name, StaffRole role) {

    /** Spring MVC logs response bodies at DEBUG: keep the name out of that text (NFR-16). */
    @Override
    public String toString() {
        return "TeacherView[id=" + id + ", role=" + role + "]";
    }
}
