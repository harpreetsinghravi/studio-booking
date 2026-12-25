package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassIds;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "staff": rosters and staff cancellation. Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/staff")
@Tag(name = "staff")
class StaffBookingController {

    private final ClassRosters rosters;
    private final StaffBookings bookings;

    StaffBookingController(ClassRosters rosters, StaffBookings bookings) {
        this.rosters = rosters;
        this.bookings = bookings;
    }

    @GetMapping("/classes/{classId}/roster")
    Roster getRoster(@PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return rosters.of(ClassIds.parse(classId));
    }

    @PostMapping("/bookings/{bookingId}/cancel")
    StaffBooking cancelBookingForCustomer(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String bookingId) {
        return bookings.cancel(BookingIds.parse(bookingId));
    }
}
