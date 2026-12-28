package com.example.studiobooking.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.transaction.support.TransactionTemplate;

/** A small studio for the privacy tests: Mira teaches, Ana and Ben are customers, all signed in over real HTTP. */
final class PrivacyWorld {

    static final String NOW = "2027-01-04T10:00";

    final RestTestClient client;
    final TestAccounts accounts;
    final TestClasses classes;
    final JdbcClient jdbc;
    final TransactionTemplate tx;

    UUID mira;
    UUID ana;
    UUID ben;
    String anaEmail;
    String benEmail;
    String miraEmail;

    PrivacyWorld(
            RestTestClient client,
            TestAccounts accounts,
            TestClasses classes,
            MutableClock clock,
            JdbcClient jdbc,
            TransactionTemplate tx) {
        this.client = client;
        this.accounts = accounts;
        this.classes = classes;
        this.jdbc = jdbc;
        this.tx = tx;
        tx.executeWithoutResult(status -> {
            classes.clear();
            jdbc.sql("delete from account_closures").update();
        });
        accounts.reset();
        clock.set(TestClasses.studioTime(NOW).toInstant());
        miraEmail = "mira.chen@example.com";
        anaEmail = "ana.ruiz@example.com";
        benEmail = "ben.okafor@example.com";
        mira = accounts.active(miraEmail, "Mira Chen", Role.TEACHER);
        ana = accounts.customer(anaEmail, "Ana Ruiz", true);
        ben = accounts.customer(benEmail, "Ben Okafor", true);
    }

    ApiSession signIn(String email) {
        var session = new ApiSession(client);
        var answer = session.login(email, TestAccounts.PASSWORD);
        assertThat(answer.status()).as(answer.body()).isEqualTo(200);
        return session;
    }

    UUID aClass(String title, String start, int capacity) {
        return classes.scheduled(mira, title, start, capacity);
    }

    static String book(ApiSession customer, UUID classId) {
        return created(customer.post("/api/v1/me/bookings", Map.of("classId", classId.toString())));
    }

    static String join(ApiSession customer, UUID classId) {
        return created(customer.post("/api/v1/me/waitlist-entries", Map.of("classId", classId.toString())));
    }

    static ApiSession.Answer bookFor(ApiSession staff, UUID classId, UUID customer) {
        return staff.post("/api/v1/staff/classes/" + classId + "/bookings", Map.of("customerId", customer.toString()));
    }

    static ApiSession.Answer close(ApiSession customer) {
        return customer.post("/api/v1/me/closure", Map.of("password", TestAccounts.PASSWORD));
    }

    static String created(ApiSession.Answer answer) {
        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        return answer.json().get("id").asString();
    }

    static String type(ApiSession.Answer answer) {
        var type = answer.json().get("type").asString();
        return type.substring(type.lastIndexOf('/') + 1);
    }

    List<String> strings(String sql, Object... ids) {
        return tx.execute(status -> {
            var statement = jdbc.sql(sql);
            for (var id : ids) {
                statement = statement.param(id);
            }
            return statement.query(String.class).list();
        });
    }

    String one(String sql, Object... ids) {
        return strings(sql, ids).getFirst();
    }

    /** {@code TEMPLATE STATUS} of every outbox row, in order of queueing. */
    List<String> outbox() {
        return strings("select template || ' ' || status from email_outbox order by created_at, id");
    }
}
