package com.example.studiobooking.notifications;

import java.util.Map;

/**
 * One email to queue: the template, the recipient and a minimal snapshot of what the template needs (names, link
 * URL, instants as ISO text). Never a password. The payload is stored for up to 30 days (NFR-28).
 */
public record EmailRequest(EmailTemplate template, String recipient, Map<String, String> payload) {

    public EmailRequest {
        payload = Map.copyOf(payload);
    }

    @Override
    public String toString() {
        return "EmailRequest[template=" + template + "]";
    }
}
