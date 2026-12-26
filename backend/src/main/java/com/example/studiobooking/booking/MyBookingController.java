package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassIds;
import com.example.studiobooking.common.web.OwnAccountHeader;
import com.example.studiobooking.common.web.PageBounds;
import com.example.studiobooking.common.web.PageResponse;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/** Contract tag "me": the customer's own bookings. Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/me")
@Tag(name = "me")
class MyBookingController {

    private final CustomerBookings bookings;

    MyBookingController(CustomerBookings bookings) {
        this.bookings = bookings;
    }

    @PostMapping("/bookings")
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<MyBooking> createMyBooking(@Valid @RequestBody CreateBookingRequest request) {
        var created = bookings.book(Objects.requireNonNull(request.classId()));
        var location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location).body(created);
    }

    @GetMapping("/booking-items")
    PageResponse<MyBookingItem> listMyBookingItems(
            @RequestParam MyItemScope scope,
            @RequestParam(defaultValue = "0") @Min(value = 0, message = "Page must be 0 or more") int page,
            @RequestParam(defaultValue = "20")
                    @Min(value = 1, message = "Size must be between 1 and 100")
                    @Max(value = 100, message = "Size must be between 1 and 100")
                    int size) {
        PageBounds.requireReachable(page, size);
        return bookings.items(scope, page, size);
    }

    @GetMapping("/bookings/{bookingId}")
    MyBooking getMyBooking(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String bookingId) {
        return bookings.one(BookingIds.parse(bookingId));
    }

    @PostMapping("/bookings/{bookingId}/cancel")
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    MyBooking cancelMyBooking(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String bookingId) {
        return bookings.cancel(BookingIds.parse(bookingId));
    }

    @GetMapping("/class-states/{classId}")
    MyClassState getMyClassState(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return bookings.stateFor(ClassIds.parse(classId));
    }
}
