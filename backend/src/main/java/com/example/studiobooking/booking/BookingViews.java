package com.example.studiobooking.booking;

import com.example.studiobooking.accounts.CustomerContact;
import com.example.studiobooking.classes.ClassRef;
import com.example.studiobooking.notifications.EmailRequest;
import com.example.studiobooking.notifications.EmailTemplate;
import com.example.studiobooking.notifications.Notifications;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** What a stored booking becomes: the customer's and the staff's shapes, and the emails about it. */
final class BookingViews {

    /** Payload keys by which a later command finds the emails it has made untrue. The renderer ignores them. */
    static final String CLASS_ID = "classId";

    static final String BOOKING_ID = "bookingId";

    static final String CUSTOMER_ID = "customerId";

    private BookingViews() {}

    static MyBooking mine(Booking booking, ClassRef classInfo, Instant now, @Nullable AttendanceValue attendance) {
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
                // Only a booking that was held can say whether its holder came.
                booking.getStatus() == BookingStatus.CONFIRMED ? attendance : null);
    }

    static MyWaitlistEntry waiting(
            PlacedEntry placed, ClassRef classInfo, @Nullable UUID promotedBookingId, Instant now) {
        var entry = placed.entry();
        return new MyWaitlistEntry(
                Objects.requireNonNull(entry.getId()),
                classInfo,
                entry.getStatus(),
                entry.getStatus() == WaitlistStatus.WAITING && now.isBefore(classInfo.promotionCutoff()),
                placed.position(),
                entry.getJoinedAt(),
                entry.getEndedAt(),
                promotedBookingId);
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
                        "name",
                        contact.name(),
                        "classTitle",
                        classInfo.title(),
                        "teacherName",
                        classInfo.teacherName(),
                        "startAt",
                        classInfo.startAt().toString(),
                        "bookedAt",
                        booking.getBookedAt().toString(),
                        "cancelBy",
                        booking.getCancelBy().toString(),
                        CLASS_ID,
                        classInfo.id().toString(),
                        BOOKING_ID,
                        Objects.requireNonNull(booking.getId()).toString()));
    }

    /** To the promoted customer only (FR-48). */
    static EmailRequest promotion(CustomerContact contact, ClassRef classInfo, Booking booking) {
        return new EmailRequest(
                EmailTemplate.SEAT_PROMOTED,
                contact.email(),
                Map.of(
                        "name",
                        contact.name(),
                        "classTitle",
                        classInfo.title(),
                        "teacherName",
                        classInfo.teacherName(),
                        "startAt",
                        classInfo.startAt().toString(),
                        "cancelBy",
                        booking.getCancelBy().toString(),
                        CLASS_ID,
                        classInfo.id().toString(),
                        BOOKING_ID,
                        Objects.requireNonNull(booking.getId()).toString()));
    }

    /**
     * What a new booking makes untrue for its own customer: that they got no seat on this class, or that their booking
     * on it is cancelled.
     */
    static void skipOvertakenByBooking(Notifications notifications, UUID classId, UUID customerId) {
        notifications.skipPending(
                Set.of(EmailTemplate.WAITLIST_CLOSED, EmailTemplate.BOOKING_CANCELLED),
                Map.of(CLASS_ID, classId.toString(), CUSTOMER_ID, customerId.toString()),
                "BookedSince");
    }

    /** To the customer only, whoever cancelled (FR-49, FR-52). */
    static EmailRequest cancellation(CustomerContact contact, ClassRef classInfo) {
        return notice(EmailTemplate.BOOKING_CANCELLED, contact, classInfo);
    }

    /** To someone who was waiting when the waitlist closed (FR-50). */
    static EmailRequest noSeat(CustomerContact contact, ClassRef classInfo) {
        return notice(EmailTemplate.WAITLIST_CLOSED, contact, classInfo);
    }

    /** To everyone whose booking or place a class cancellation ended (FR-51). */
    static EmailRequest classCancelled(CustomerContact contact, ClassRef classInfo) {
        return notice(EmailTemplate.CLASS_CANCELLED, contact, classInfo);
    }

    private static EmailRequest notice(EmailTemplate template, CustomerContact contact, ClassRef classInfo) {
        return new EmailRequest(
                template,
                contact.email(),
                Map.of(
                        "name",
                        contact.name(),
                        "classTitle",
                        classInfo.title(),
                        "teacherName",
                        classInfo.teacherName(),
                        "startAt",
                        classInfo.startAt().toString(),
                        CLASS_ID,
                        classInfo.id().toString(),
                        CUSTOMER_ID,
                        contact.id().toString()));
    }
}
