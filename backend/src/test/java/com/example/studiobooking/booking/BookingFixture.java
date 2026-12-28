package com.example.studiobooking.booking;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestPrincipals;
import java.util.UUID;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Requests and reads the booking tests share: the whole application through MockMvc, security included. */
record BookingFixture(MockMvc mvc, MutableClock clock, JdbcClient jdbc, TransactionTemplate tx) {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    record Answer(int status, String body, String location, String retryAfter) {

        JsonNode json() {
            return JSON.readTree(body);
        }

        String type() {
            var type = json().get("type").asString();
            return type.substring(type.lastIndexOf('/') + 1);
        }
    }

    void now(String studioLocal) {
        clock.set(studioTime(studioLocal).toInstant());
    }

    Answer send(MockHttpServletRequestBuilder request) {
        try {
            var response = mvc.perform(request).andReturn().getResponse();
            return new Answer(
                    response.getStatus(),
                    response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8),
                    response.getHeader("Location"),
                    response.getHeader("Retry-After"));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    Answer book(UUID customer, UUID classId) {
        return book(customer, "{\"classId\":\"" + classId + "\"}");
    }

    Answer book(UUID customer, String body) {
        return send(post("/api/v1/me/bookings")
                .header("X-Account-Id", customer)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant()))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    Answer state(UUID customer, Object classId) {
        return send(get("/api/v1/me/class-states/" + classId)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant())));
    }

    Answer items(UUID customer, String query) {
        return send(get("/api/v1/me/booking-items?" + query)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant())));
    }

    Answer mine(UUID customer, Object bookingId) {
        return send(get("/api/v1/me/bookings/" + bookingId)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant())));
    }

    Answer cancel(UUID customer, Object bookingId) {
        return send(post("/api/v1/me/bookings/" + bookingId + "/cancel")
                .header("X-Account-Id", customer)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant()))
                .with(csrf()));
    }

    Answer cancelFor(UUID teacher, Object bookingId) {
        return send(post("/api/v1/staff/bookings/" + bookingId + "/cancel")
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf()));
    }

    Answer join(UUID customer, Object classId) {
        return joinWith(customer, "{\"classId\":\"" + classId + "\"}");
    }

    Answer joinWith(UUID customer, String body) {
        return send(post("/api/v1/me/waitlist-entries")
                .header("X-Account-Id", customer)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant()))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    Answer entry(UUID customer, Object entryId) {
        return send(get("/api/v1/me/waitlist-entries/" + entryId)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant())));
    }

    Answer leave(UUID customer, Object entryId) {
        return send(post("/api/v1/me/waitlist-entries/" + entryId + "/leave")
                .header("X-Account-Id", customer)
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant()))
                .with(csrf()));
    }

    /** Closing needs the password; each call from an address of its own, so the per-address limit stays out of it. */
    Answer close(UUID customer) {
        var address = "10." + (customer.hashCode() & 0xff) + "." + ((customer.hashCode() >>> 8) & 0xff) + ".7";
        return send(post("/api/v1/me/closure")
                .header("X-Account-Id", customer)
                .with(request -> {
                    request.setRemoteAddr(address);
                    return request;
                })
                .with(TestPrincipals.signedInAt(customer, Role.CUSTOMER, clock.instant()))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\":\"" + TestAccounts.PASSWORD + "\"}"));
    }

    Answer roster(UUID teacher, UUID classId) {
        return send(get("/api/v1/staff/classes/" + classId + "/roster")
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant())));
    }

    Answer bookFor(UUID teacher, Object classId, Object customer) {
        return staffPost(teacher, "/api/v1/staff/classes/" + classId + "/bookings", customer);
    }

    Answer waitlistFor(UUID teacher, Object classId, Object customer) {
        return staffPost(teacher, "/api/v1/staff/classes/" + classId + "/waitlist-entries", customer);
    }

    private Answer staffPost(UUID teacher, String path, Object customer) {
        return send(post(path)
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"customerId\":\"" + customer + "\"}"));
    }

    Answer waitlist(UUID teacher, Object classId, String query) {
        return send(get("/api/v1/staff/classes/" + classId + "/waitlist" + query)
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant())));
    }

    Answer mark(UUID teacher, Object bookingId, String value) {
        return send(put("/api/v1/staff/bookings/" + bookingId + "/attendance")
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"value\":\"" + value + "\"}"));
    }

    Answer details(UUID classId) {
        return send(get("/api/v1/classes/" + classId));
    }

    Answer edit(UUID teacher, UUID classId, String startLocal, int duration) {
        return edit(teacher, classId, "Pinch pots", startLocal, duration, 6);
    }

    /** An edit of a class nobody has edited yet, by its teacher. */
    Answer edit(UUID teacher, UUID classId, String title, String startLocal, int duration, int capacity) {
        var body = """
                {"title":"%s","description":"A fixture class for tests.","startLocal":"%s",
                 "durationMinutes":%d,"teacherId":"%s","capacity":%d}""".formatted(title, startLocal, duration, teacher, capacity);
        return send(put("/api/v1/staff/classes/" + classId)
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf())
                .header("If-Match", "\"0\"")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    Answer remove(UUID teacher, UUID classId) {
        return send(delete("/api/v1/staff/classes/" + classId)
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf()));
    }

    Answer cancelClass(UUID teacher, Object classId) {
        return send(post("/api/v1/staff/classes/" + classId + "/cancel")
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf()));
    }

    /** A capacity change sent from the class as it is stored now (FR-61, FR-62). */
    Answer resize(UUID teacher, UUID classId, int capacity) {
        var row =
                tx.execute(status -> jdbc.sql("""
                        select title, version,
                               to_char(start_at at time zone 'America/New_York', 'YYYY-MM-DD"T"HH24:MI') as start_local
                        from classes where id = :id""").param("id", classId).query().singleRow());
        var body = """
                {"title":"%s","description":"A fixture class for tests.","startLocal":"%s",
                 "durationMinutes":120,"teacherId":"%s","capacity":%d}""".formatted(row.get("title"), row.get("start_local"), teacher, capacity);
        return send(put("/api/v1/staff/classes/" + classId)
                .with(TestPrincipals.signedInAt(teacher, Role.TEACHER, clock.instant()))
                .with(csrf())
                .header("If-Match", "\"" + row.get("version") + "\"")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    /** Holds the class row, as a command in progress does. */
    void lockClass(UUID classId) {
        jdbc.sql("select id from classes where id = :id for update")
                .param("id", classId)
                .query(UUID.class)
                .single();
    }

    long bookingsOf(UUID customer) {
        return tx.execute(status -> jdbc.sql("select count(*) from bookings where customer_id = :id")
                .param("id", customer)
                .query(Long.class)
                .single());
    }

    /** The counter and the rows it stands for, which must always agree. */
    void assertSeats(UUID classId, int expected) {
        var row =
                tx.execute(status -> jdbc.sql("""
                        select confirmed_count,
                               (select count(*) from bookings b where b.class_id = c.id and b.status = 'CONFIRMED') as held
                        from classes c where c.id = :id""").param("id", classId).query().singleRow());
        assertThat(((Number) row.get("confirmed_count")).intValue()).isEqualTo(expected);
        assertThat(((Number) row.get("held")).intValue()).isEqualTo(expected);
    }
}
