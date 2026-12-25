package com.example.studiobooking.booking;

import com.example.studiobooking.classes.StaffClassListItem;
import java.util.List;

/** Contract schema Roster: who holds a seat in one class. At most 30 rows, so never paged. */
public record Roster(StaffClassListItem classInfo, List<RosterBooking> bookings, AttendanceWindow attendanceWindow) {}
