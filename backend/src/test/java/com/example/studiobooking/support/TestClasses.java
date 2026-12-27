package com.example.studiobooking.support;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Test fixture: writes classes, their bookings and their waitlist entries with plain SQL, so a class's counts are
 * what the database triggers make of real rows. Times are studio wall-clock times.
 */
@Component
@Transactional // the pool runs with auto-commit off: statements outside a transaction are never committed
public class TestClasses {

    private static final ZoneId STUDIO = ZoneId.of("America/New_York");

    private final JdbcClient jdbc;

    TestClasses(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public static OffsetDateTime studioTime(String local) {
        return OffsetDateTime.ofInstant(
                LocalDateTime.parse(local).atZone(STUDIO).toInstant(), ZoneOffset.UTC);
    }

    public UUID scheduled(UUID teacherId, String title, String startLocal, int capacity) {
        var id = UUID.randomUUID();
        var start = studioTime(startLocal);
        jdbc.sql("""
                        insert into classes (id, title, description, start_at, duration_minutes, teacher_id, capacity,
                                             status, identity_retained_until)
                        values (:id, :title, 'A fixture class for tests.', :start, 120, :teacher, :capacity,
                                'SCHEDULED', :until)""")
                .param("id", id)
                .param("title", title)
                .param("start", start)
                .param("teacher", teacherId)
                .param("capacity", capacity)
                .param("until", start.plusMonths(24))
                .update();
        return id;
    }

    /** A scheduled class with this many customers booked on it. */
    public UUID aClassWithBookings(UUID teacherId, String title, String startLocal, int capacity, int bookings) {
        var id = scheduled(teacherId, title, startLocal, capacity);
        book(id, bookings);
        return id;
    }

    /** Books this many new customers on the class and returns their account ids. */
    public List<UUID> book(UUID classId, int bookings) {
        return IntStream.range(0, bookings)
                .mapToObj(i -> {
                    var customer = customerWhoNeverSignsIn();
                    booking(classId, customer);
                    return customer;
                })
                .toList();
    }

    /** One Confirmed booking of this customer. */
    public UUID booking(UUID classId, UUID customerId) {
        var id = UUID.randomUUID();
        jdbc.sql("""
                        insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by)
                        select :id, c.id, :customer, 'CONFIRMED', 'SELF', c.created_at, c.start_at - interval '24 hours'
                        from classes c where c.id = :class""")
                .param("id", id)
                .param("customer", customerId)
                .param("class", classId)
                .update();
        return id;
    }

    /** An Active customer with no usable password: many are needed, and bcrypt is slow on purpose. */
    public UUID customerWhoNeverSignsIn() {
        var id = UUID.randomUUID();
        jdbc.sql("""
                        insert into accounts (id, role, status, name, email, password_hash, adult_confirmed_at,
                                              email_confirmed_at)
                        values (:id, 'CUSTOMER', 'ACTIVE', 'Fixture Customer', :email, '{bcrypt}!fixture', now(), now())""")
                .param("id", id)
                .param("email", "fixture-" + id + "@example.com")
                .update();
        return id;
    }

    /** Puts this many new customers on the class's waitlist, in order, and returns their entry ids. */
    public List<UUID> waiting(UUID classId, int entries) {
        return IntStream.range(0, entries)
                .mapToObj(i -> entry(classId, customerWhoNeverSignsIn()))
                .toList();
    }

    /** One Waiting entry of this customer, at the back of the queue. */
    public UUID entry(UUID classId, UUID customerId) {
        var id = UUID.randomUUID();
        jdbc.sql("""
                        insert into waitlist_entries (id, class_id, customer_id, status, source, joined_at)
                        values (:id, :class, :customer, 'WAITING', 'SELF', now())""")
                .param("id", id)
                .param("class", classId)
                .param("customer", customerId)
                .update();
        return id;
    }

    public void cancel(UUID id) {
        jdbc.sql("update classes set status = 'CANCELLED', cancelled_at = now() where id = :id")
                .param("id", id)
                .update();
    }

    /** A class that has had a booking, since cancelled: history, and no seat taken. */
    public void history(UUID id) {
        var booking = booking(id, customerWhoNeverSignsIn());
        jdbc.sql("""
                        update bookings set status = 'CANCELLED_BY_CUSTOMER', cancelled_at = booked_at
                        where id = :id""").param("id", booking).update();
    }

    public void closeWaitlist(UUID id) {
        jdbc.sql("update classes set waitlist_closed_at = now() where id = :id")
                .param("id", id)
                .update();
    }

    public long count() {
        return jdbc.sql("select count(*) from classes").query(Long.class).single();
    }

    public void clear() {
        jdbc.sql("delete from attendance_marks").update();
        jdbc.sql("delete from bookings").update();
        jdbc.sql("delete from waitlist_entries").update();
        jdbc.sql("delete from classes").update();
    }
}
