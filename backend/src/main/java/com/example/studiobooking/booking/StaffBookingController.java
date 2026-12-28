package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassIds;
import com.example.studiobooking.common.web.PageBounds;
import com.example.studiobooking.common.web.PageResponse;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.net.URI;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/** Contract tag "staff": rosters, waitlists, attendance, and booking and cancelling for a customer. Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/staff")
@Tag(name = "staff")
class StaffBookingController {

    private final ClassRosters rosters;
    private final StaffBookings bookings;
    private final ClassWaitlist waitlist;
    private final Attendance attendance;

    StaffBookingController(
            ClassRosters rosters, StaffBookings bookings, ClassWaitlist waitlist, Attendance attendance) {
        this.rosters = rosters;
        this.bookings = bookings;
        this.waitlist = waitlist;
        this.attendance = attendance;
    }

    @GetMapping("/classes/{classId}/roster")
    Roster getRoster(@PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return rosters.of(ClassIds.parse(classId));
    }

    @GetMapping("/classes/{classId}/waitlist")
    PageResponse<RosterWaitlistEntry> getClassWaitlist(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId,
            @RequestParam(defaultValue = "0") @Min(value = 0, message = "Page must be 0 or more") int page,
            @RequestParam(defaultValue = "20")
                    @Min(value = 1, message = "Size must be between 1 and 100")
                    @Max(value = 100, message = "Size must be between 1 and 100")
                    int size) {
        PageBounds.requireReachable(page, size);
        return waitlist.of(ClassIds.parse(classId), page, size);
    }

    @PostMapping("/classes/{classId}/bookings")
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<StaffBooking> bookForCustomer(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId,
            @Valid @RequestBody StaffBookingRequest request) {
        var created = bookings.book(ClassIds.parse(classId), Objects.requireNonNull(request.customerId()));
        return ResponseEntity.created(location(created.id())).body(created);
    }

    @PostMapping("/classes/{classId}/waitlist-entries")
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<RosterWaitlistEntry> addToWaitlistForCustomer(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId,
            @Valid @RequestBody StaffBookingRequest request) {
        var created = bookings.addToWaitlist(ClassIds.parse(classId), Objects.requireNonNull(request.customerId()));
        return ResponseEntity.created(location(created.entryId())).body(created);
    }

    @PutMapping("/bookings/{bookingId}/attendance")
    AttendanceMarkResponse markAttendance(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String bookingId,
            @Valid @RequestBody AttendanceRequest request) {
        return attendance.mark(BookingIds.parse(bookingId), Objects.requireNonNull(request.value()));
    }

    private static URI location(UUID id) {
        return ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(id)
                .toUri();
    }

    @PostMapping("/bookings/{bookingId}/cancel")
    StaffBooking cancelBookingForCustomer(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String bookingId) {
        return bookings.cancel(BookingIds.parse(bookingId));
    }
}
