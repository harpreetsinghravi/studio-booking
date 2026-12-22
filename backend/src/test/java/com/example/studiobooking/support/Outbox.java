package com.example.studiobooking.support;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Test fixture: reads the email outbox (the integration tests' view of "an email was queued"). */
@Component
@Transactional // the pool runs with auto-commit off: statements outside a transaction are never committed
public class Outbox {

    private static final Pattern TOKEN = Pattern.compile("#token=([A-Za-z0-9_-]+)");

    private final JdbcClient jdbc;

    Outbox(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> rowsTo(String email) {
        return jdbc.sql("select * from email_outbox where recipient_email = :email order by created_at, id")
                .param("email", email.toLowerCase(java.util.Locale.ROOT))
                .query()
                .listOfRows();
    }

    public long count() {
        return jdbc.sql("select count(*) from email_outbox").query(Long.class).single();
    }

    /** The newest link token queued for this address, taken from the payload's link (fragment form). */
    public String latestToken(String email) {
        var payload = jdbc.sql("""
                        select payload::text from email_outbox where recipient_email = :email
                        order by created_at desc, id desc limit 1""")
                .param("email", email.toLowerCase(java.util.Locale.ROOT))
                .query(String.class)
                .single();
        var matcher = TOKEN.matcher(payload);
        if (!matcher.find()) {
            throw new IllegalStateException("no token in the newest email for " + email);
        }
        return matcher.group(1);
    }
}
