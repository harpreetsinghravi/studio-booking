package com.example.studiobooking.privacy;

import com.example.studiobooking.accounts.CustomerAccounts;
import com.example.studiobooking.booking.BookingRecords;
import com.example.studiobooking.booking.MyBooking;
import com.example.studiobooking.booking.MyWaitlistEntry;
import java.time.Instant;
import java.util.List;

/** Contract schema MyDataExport: the file a customer downloads. */
record MyDataExport(
        Instant exportedAt,
        CustomerAccounts.Details account,
        List<MyBooking> bookings,
        List<MyWaitlistEntry> waitlistEntries,
        List<BookingRecords.Mark> attendanceMarks) {}
