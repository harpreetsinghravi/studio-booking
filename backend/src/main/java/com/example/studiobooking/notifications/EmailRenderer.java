package com.example.studiobooking.notifications;

import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Instant;
import java.util.Map;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;

/**
 * Renders the email templates from Java text blocks (ADR-005 §3). Every interpolated value is HTML-escaped in the
 * HTML part, and CR and LF are removed from anything that reaches a header (threat T-4). The footer is the studio
 * name and postal address (FR-94). No marketing content (ASSUMPTION-17).
 */
@Component
class EmailRenderer {

    private final StudioInfo studio;

    private final StudioTime studioTime;

    EmailRenderer(StudioInfo studio, StudioTime studioTime) {
        this.studio = studio;
        this.studioTime = studioTime;
    }

    RenderedEmail render(EmailTemplate template, Map<String, String> payload) {
        var email = switch (template) {
            case SET_PASSWORD -> setPassword(payload);
            case RESET_PASSWORD -> resetPassword(payload);
            case CONFIRM_EMAIL -> confirmEmail(payload);
            case BOOKING_CONFIRMED -> bookingConfirmed(payload);
            case SEAT_PROMOTED -> seatPromoted(payload);
            case BOOKING_CANCELLED -> bookingCancelled(payload);
            case WAITLIST_CLOSED -> waitlistClosed(payload);
            case CLASS_CANCELLED -> classCancelled(payload);
        };
        return new RenderedEmail(email.subject(), email.text(), document(email.subject(), email.html()));
    }

    /** A whole HTML document: mail readers and screen readers take the language and the name from it (WCAG 3.1.1). */
    private static String document(String subject, String body) {
        return """
                <!doctype html>
                <html lang="en">
                <head>
                <meta charset="utf-8">
                <title>%s</title>
                </head>
                <body>
                %s</body>
                </html>
                """.formatted(escape(subject), body);
    }

    private RenderedEmail setPassword(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var role = payload.getOrDefault("roleLabel", "staff member");
        var link = payload.getOrDefault("link", "");
        var hours = payload.getOrDefault("validHours", "72");
        var subject = headerValue("Set your password for " + studio.name());
        var text = """
                Hello %s,

                You have been invited to the back office of %s as %s. Choose a password to finish setting up your account:

                %s

                This link works for %s hours and can be used once. If you were not expecting this email,
                you can ignore it: nothing happens until the link is used.

                %s
                """.formatted(plain(name), plain(studio.name()), articleFor(role), link, hours, footerText());
        var html = """
                <p>Hello %s,</p>
                <p>You have been invited to the back office of %s as %s. Choose a password to finish setting up your account:</p>
                <p><a href="%s">Set your password</a></p>
                <p>This link works for %s hours and can be used once. If you were not expecting this email,
                you can ignore it: nothing happens until the link is used.</p>
                <p>%s</p>
                """.formatted(
                        escape(name),
                        escape(studio.name()),
                        escape(articleFor(role)),
                        escape(link),
                        escape(hours),
                        footerHtml());
        return new RenderedEmail(subject, text, html);
    }

    private RenderedEmail resetPassword(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var link = payload.getOrDefault("link", "");
        var minutes = payload.getOrDefault("validMinutes", "60");
        var subject = headerValue("Reset your password for " + studio.name());
        var text = """
                Hello %s,

                Someone asked to reset the password of your account at %s. Choose a new password:

                %s

                This link works for %s minutes and can be used once. If you did not ask for it,
                you can ignore this email: your password stays as it is.

                %s
                """.formatted(plain(name), plain(studio.name()), link, minutes, footerText());
        var html = """
                <p>Hello %s,</p>
                <p>Someone asked to reset the password of your account at %s. Choose a new password:</p>
                <p><a href="%s">Reset your password</a></p>
                <p>This link works for %s minutes and can be used once. If you did not ask for it,
                you can ignore this email: your password stays as it is.</p>
                <p>%s</p>
                """.formatted(escape(name), escape(studio.name()), escape(link), escape(minutes), footerHtml());
        return new RenderedEmail(subject, text, html);
    }

    private RenderedEmail confirmEmail(Map<String, String> payload) {
        var link = payload.getOrDefault("link", "");
        var hours = payload.getOrDefault("validHours", "24");
        var subject = headerValue("Choose your password for " + studio.name());
        var text = """
                Hello,

                Someone used this address to sign up at %s. Choose a password to finish:

                %s

                This link works for %s hours and can be used once. If it wasn’t you, ignore this email:
                nobody can use the account without this link.

                %s
                """.formatted(plain(studio.name()), link, hours, footerText());
        var html = """
                <p>Hello,</p>
                <p>Someone used this address to sign up at %s. Choose a password to finish:</p>
                <p><a href="%s">Choose your password</a></p>
                <p>This link works for %s hours and can be used once. If it wasn’t you, ignore this email:
                nobody can use the account without this link.</p>
                <p>%s</p>
                """.formatted(escape(studio.name()), escape(link), escape(hours), footerHtml());
        return new RenderedEmail(subject, text, html);
    }

    /** The booking, the cancel-by time and how to reach the studio; nothing else (FR-94, AC-18.9). */
    private RenderedEmail bookingConfirmed(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var title = payload.getOrDefault("classTitle", "");
        var teacher = payload.getOrDefault("teacherName", "");
        var start = Instant.parse(payload.getOrDefault("startAt", ""));
        var cancelBy = Instant.parse(payload.getOrDefault("cancelBy", ""));
        var bookedAt = Instant.parse(payload.getOrDefault("bookedAt", ""));
        // Booked after the cancel-by time: a deadline in the past would read as a chance to cancel (FR-32).
        var cancelling = cancellingBy(bookedAt, cancelBy);
        var when = studioTime.display(start);
        var subject = headerValue("Booking confirmed: " + title + ", " + when);
        var text = """
                Hello %s,

                Your seat is confirmed.

                %s
                %s
                Teacher: %s

                %s

                Questions? Call %s or write to %s.

                %s
                """.formatted(
                        plain(name),
                        plain(title),
                        when,
                        plain(teacher),
                        cancelling,
                        plain(studio.phone()),
                        plain(studio.email()),
                        footerText());
        var html = """
                <p>Hello %s,</p>
                <p>Your seat is confirmed.</p>
                <p><strong>%s</strong><br>%s<br>Teacher: %s</p>
                <p>%s</p>
                <p>Questions? Call %s or write to %s.</p>
                <p>%s</p>
                """.formatted(
                        escape(name),
                        escape(title),
                        escape(when),
                        escape(teacher),
                        escape(cancelling),
                        escape(studio.phone()),
                        escape(studio.email()),
                        footerHtml());
        return new RenderedEmail(subject, text, html);
    }

    /** What the confirmation says about cancelling (AC-18.1, FR-32). */
    private String cancellingBy(Instant bookedAt, Instant cancelBy) {
        if (bookedAt.isAfter(cancelBy)) {
            return "This class starts in less than 24 hours, so this booking can’t be cancelled online. Call the studio on "
                    + plain(studio.phone()) + " if you can’t come.";
        }
        return "Cancel online until " + studioTime.display(cancelBy) + ".";
    }

    /** That the seat is theirs, the class, and until when it can be given up (FR-48, AC-28.1). */
    private RenderedEmail seatPromoted(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var title = payload.getOrDefault("classTitle", "");
        var teacher = payload.getOrDefault("teacherName", "");
        var when = studioTime.display(Instant.parse(payload.getOrDefault("startAt", "")));
        var cancelBy = studioTime.display(Instant.parse(payload.getOrDefault("cancelBy", "")));
        var subject = headerValue("You have a seat: " + title + ", " + when);
        var text = """
                Hello %s,

                A seat came free and it’s yours: you’re booked from the waitlist.

                %s
                %s
                Teacher: %s

                Cancel online until %s.

                Questions? Call %s or write to %s.

                %s
                """.formatted(
                        plain(name),
                        plain(title),
                        when,
                        plain(teacher),
                        cancelBy,
                        plain(studio.phone()),
                        plain(studio.email()),
                        footerText());
        var html = """
                <p>Hello %s,</p>
                <p>A seat came free and it’s yours: you’re booked from the waitlist.</p>
                <p><strong>%s</strong><br>%s<br>Teacher: %s</p>
                <p>Cancel online until %s.</p>
                <p>Questions? Call %s or write to %s.</p>
                <p>%s</p>
                """.formatted(
                        escape(name),
                        escape(title),
                        escape(when),
                        escape(teacher),
                        escape(cancelBy),
                        escape(studio.phone()),
                        escape(studio.email()),
                        footerHtml());
        return new RenderedEmail(subject, text, html);
    }

    /** The same words whoever cancelled: the class, and how to reach the studio (FR-49, FR-94). */
    private RenderedEmail bookingCancelled(Map<String, String> payload) {
        return classNotice(payload, "Booking cancelled", "Your booking has been cancelled.");
    }

    /** To someone who was still waiting when the waitlist closed (FR-50, AC-29.1). */
    private RenderedEmail waitlistClosed(Map<String, String> payload) {
        return classNotice(
                payload,
                "No seat came free",
                "No seat came free, so you’re not booked on this class. Its waitlist has now closed.");
    }

    /** To the booked and the waiting alike (FR-51, AC-31.1). */
    private RenderedEmail classCancelled(Map<String, String> payload) {
        return classNotice(payload, "Class cancelled", "The studio has cancelled this class.");
    }

    /** One sentence about one class, and how to reach the studio; nothing else (FR-94). */
    private RenderedEmail classNotice(Map<String, String> payload, String heading, String sentence) {
        var name = payload.getOrDefault("name", "");
        var title = payload.getOrDefault("classTitle", "");
        var teacher = payload.getOrDefault("teacherName", "");
        var when = studioTime.display(Instant.parse(payload.getOrDefault("startAt", "")));
        var subject = headerValue(heading + ": " + title + ", " + when);
        var text = """
                Hello %s,

                %s

                %s
                %s
                Teacher: %s

                Questions? Call %s or write to %s.

                %s
                """.formatted(
                        plain(name),
                        sentence,
                        plain(title),
                        when,
                        plain(teacher),
                        plain(studio.phone()),
                        plain(studio.email()),
                        footerText());
        var html = """
                <p>Hello %s,</p>
                <p>%s</p>
                <p><strong>%s</strong><br>%s<br>Teacher: %s</p>
                <p>Questions? Call %s or write to %s.</p>
                <p>%s</p>
                """.formatted(
                        escape(name),
                        escape(sentence),
                        escape(title),
                        escape(when),
                        escape(teacher),
                        escape(studio.phone()),
                        escape(studio.email()),
                        footerHtml());
        return new RenderedEmail(subject, text, html);
    }

    /** "a Teacher" or "an Admin" (the label is a fixed word chosen by the server, never user input). */
    private static String articleFor(String roleLabel) {
        var label = roleLabel.strip();
        var article = !label.isEmpty() && "AEIOUaeiou".indexOf(label.charAt(0)) >= 0 ? "an " : "a ";
        return article + label;
    }

    String footerText() {
        return studio.name() + "\n" + String.join("\n", studio.addressLines());
    }

    String footerHtml() {
        return escape(studio.name()) + "<br>"
                + String.join(
                        "<br>",
                        studio.addressLines().stream()
                                .map(EmailRenderer::escape)
                                .toList());
    }

    /** Header values never contain CR or LF (header injection). */
    static String headerValue(String value) {
        return value.replaceAll("[\\r\\n\\p{Cntrl}]+", " ").strip();
    }

    private static String plain(String value) {
        return value.replaceAll("[\\r\\n]+", " ").strip();
    }

    private static String escape(String value) {
        return HtmlUtils.htmlEscape(value);
    }
}
