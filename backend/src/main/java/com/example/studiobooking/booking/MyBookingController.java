package com.example.studiobooking.booking;

import com.example.studiobooking.classes.ClassIds;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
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
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<MyBooking> createMyBooking(@Valid @RequestBody CreateBookingRequest request) {
        var created = bookings.book(Objects.requireNonNull(request.classId()));
        var location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location).body(created);
    }

    @GetMapping("/class-states/{classId}")
    MyClassState getMyClassState(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return bookings.stateFor(ClassIds.parse(classId));
    }
}
