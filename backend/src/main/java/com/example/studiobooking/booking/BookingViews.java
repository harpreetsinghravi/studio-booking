package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import org.jspecify.annotations.Nullable;

/** What a stored booking becomes: the customer's and the staff's shapes, and the emails about it. */
final class BookingViews {

    private BookingViews() {}

    static MyBooking mine(Booking booking, ClassRef classInfo, Instant now) {
        return new MyBooking(
                Objects.requireNonNull(booking.getId()),
                classInfo,
                booking.getStatus(),
                booking.getSource(),
                booking.getBookedAt(),
                booking.getCancelBy(),
                // Cancelling at exactly the cancel-by time is allowed (RULE-04).
                booking.getStatus() == BookingStatus.CONFIRMED && !now.isAfter(booking.getCancelBy()),
                booking.getCancelledAt(),
                null);
    }

    static StaffBooking staff(Booking booking, @Nullable CustomerContact customer) {
        return new StaffBooking(
                Objects.requireNonNull(booking.getId()),
                booking.getClassId(),
                customer,
                booking.getStatus(),
                booking.getSource(),
                booking.getBookedAt(),
                booking.getCancelBy(),
                booking.getCancelledAt());
    }

    static EmailRequest confirmation(CustomerContact contact, ClassRef classInfo, Booking booking) {
        return new EmailRequest(
                EmailTemplate.BOOKING_CONFIRMED,
                contact.email(),
                Map.of(
                        "name", contact.name(),
                        "classTitle", classInfo.title(),
                        "teacherName", classInfo.teacherName(),
                        "startAt", classInfo.startAt().toString(),
                        "bookedAt", booking.getBookedAt().toString(),
                        "cancelBy", booking.getCancelBy().toString()));
    }

    /** To the customer only, whoever cancelled (FR-49, FR-52). */
    static EmailRequest cancellation(CustomerContact contact, ClassRef classInfo) {
        return new EmailRequest(
                EmailTemplate.BOOKING_CANCELLED,
                contact.email(),
                Map.of(
                        "name", contact.name(),
                        "classTitle", classInfo.title(),
                        "teacherName", classInfo.teacherName(),
                        "startAt", classInfo.startAt().toString()));
    }
}
