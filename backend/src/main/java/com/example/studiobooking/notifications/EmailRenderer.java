package com.example.studiobooking.notifications;

import static com.example.studiobooking.notifications.EmailLayout.button;
import static com.example.studiobooking.notifications.EmailLayout.classDetails;
import static com.example.studiobooking.notifications.EmailLayout.paragraph;

import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Renders the email templates from Java text blocks (ADR-005 §3), in one layout ({@link EmailLayout}). Every
 * interpolated value is HTML-escaped in the HTML part, and CR and LF are removed from anything that reaches a header
 * (threat T-4). The footer is the studio name and postal address (FR-94). No marketing content (ASSUMPTION-17).
 */
@Component
class EmailRenderer {

    private final StudioInfo studio;

    private final StudioTime studioTime;

    private final String publicBaseUrl;

    private final EmailLayout layout;

    private final Clock clock;

    EmailRenderer(
            StudioInfo studio,
            StudioTime studioTime,
            Clock clock,
            @Value("${app.public-base-url}") String publicBaseUrl) {
        this.clock = clock;
        this.studio = studio;
        this.studioTime = studioTime;
        this.publicBaseUrl =
                publicBaseUrl.endsWith("/") ? publicBaseUrl.substring(0, publicBaseUrl.length() - 1) : publicBaseUrl;
        this.layout = new EmailLayout(studio);
    }

    RenderedEmail render(EmailTemplate template, Map<String, String> payload) {
        return switch (template) {
            case SET_PASSWORD -> setPassword(payload);
            case RESET_PASSWORD -> resetPassword(payload);
            case CONFIRM_EMAIL ->
                payload.containsKey(Notifications.CHANGE_OF) ? confirmNewAddress(payload) : confirmEmail(payload);
            case BOOKING_CONFIRMED -> bookingConfirmed(payload);
            case SEAT_PROMOTED -> seatPromoted(payload);
            case BOOKING_CANCELLED -> bookingCancelled(payload);
            case WAITLIST_CLOSED -> waitlistClosed(payload);
            case CLASS_CANCELLED -> classCancelled(payload);
            case ACCOUNT_CLOSED -> accountClosed(payload);
            case DELETION_WARNING -> deletionWarning(payload);
        };
    }

    private RenderedEmail setPassword(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var role = payload.getOrDefault("roleLabel", "staff member");
        var link = payload.getOrDefault("link", "");
        var hours = payload.getOrDefault("validHours", "72");
        var subject = headerValue("Set your password for " + studio.name());
        var invited = "You have been invited to the back office of " + studio.name() + " as " + articleFor(role)
                + ". Choose a password to finish setting up your account:";
        var lifetime = "This link works for " + hours + " hours and can be used once.";
        var unexpected = "If you weren’t expecting this, ignore this email: nothing happens until the link is used.";
        var text = """
                Hello %s,

                %s

                %s

                %s

                %s

                %s

                %s
                """.formatted(
                        plain(name), plain(invited), link, plain(lifetime), unexpected, questions(), footerText());
        return email(
                subject,
                text,
                "Set your password",
                List.of(
                        paragraph("Hello " + name + ","),
                        paragraph(invited),
                        button("Set your password", link),
                        paragraph(lifetime),
                        paragraph(unexpected),
                        layout.contactParagraph(questions())));
    }

    private RenderedEmail resetPassword(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var link = payload.getOrDefault("link", "");
        var minutes = payload.getOrDefault("validMinutes", "60");
        var subject = headerValue("Reset your password for " + studio.name());
        var asked =
                "Someone asked to reset the password of your account at " + studio.name() + ". Choose a new password:";
        var lifetime = "This link works for " + minutes + " minutes and can be used once.";
        var unexpected = "If it wasn’t you, ignore this email: your password stays as it is.";
        var text =
                """
                Hello %s,

                %s

                %s

                %s

                %s

                %s

                %s
                """.formatted(plain(name), plain(asked), link, plain(lifetime), unexpected, questions(), footerText());
        return email(
                subject,
                text,
                "Reset your password",
                List.of(
                        paragraph("Hello " + name + ","),
                        paragraph(asked),
                        button("Reset your password", link),
                        paragraph(lifetime),
                        paragraph(unexpected),
                        layout.contactParagraph(questions())));
    }

    private RenderedEmail confirmEmail(Map<String, String> payload) {
        var link = payload.getOrDefault("link", "");
        var hours = payload.getOrDefault("validHours", "24");
        var subject = headerValue("Choose your password for " + studio.name());
        var signedUp = "Someone used this address to sign up at " + studio.name() + ". Choose a password to finish:";
        var lifetime = "This link works for " + hours + " hours and can be used once.";
        var unexpected = "If it wasn’t you, ignore this email: nobody can use the account without this link.";
        var removed = "If nobody chooses a password, this sign-up is deleted after 7 days.";
        var text =
                """
                Hello,

                %s

                %s

                %s

                %s

                %s

                %s

                %s
                """.formatted(plain(signedUp), link, plain(lifetime), unexpected, removed, questions(), footerText());
        return email(
                subject,
                text,
                "Choose your password",
                List.of(
                        paragraph("Hello,"),
                        paragraph(signedUp),
                        button("Choose your password", link),
                        paragraph(lifetime),
                        paragraph(unexpected),
                        paragraph(removed),
                        layout.contactParagraph(questions())));
    }

    /** To the new address, which may turn out to be a stranger's: no name, and nothing happens without the link. */
    private RenderedEmail confirmNewAddress(Map<String, String> payload) {
        var link = payload.getOrDefault("link", "");
        var hours = payload.getOrDefault("validHours", "24");
        var subject = headerValue("Confirm your new email address for " + studio.name());
        var asked = "Someone asked to use this address for their account at " + studio.name()
                + ". Confirm it to sign in with it from now on:";
        var lifetime = "This link works for " + hours + " hours and can be used once.";
        var unexpected = "If it wasn’t you, ignore this email: nothing changes unless the link is used.";
        var text = """
                Hello,

                %s

                %s

                %s

                %s

                %s

                %s
                """.formatted(plain(asked), link, plain(lifetime), unexpected, questions(), footerText());
        return email(
                subject,
                text,
                "Confirm your new email address",
                List.of(
                        paragraph("Hello,"),
                        paragraph(asked),
                        button("Confirm this address", link),
                        paragraph(lifetime),
                        paragraph(unexpected),
                        layout.contactParagraph(questions())));
    }

    /** The sentence of AC-39.1, what deletion removes, and the two ways to stop it. */
    private RenderedEmail deletionWarning(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var date = studioTime.displayDate(Instant.parse(payload.getOrDefault("deletionDueAt", "")));
        var sentence = "Your account will be deleted on " + date + " unless you sign in or book a class";
        var why = "You haven’t used your account at " + studio.name() + " for a long time.";
        var removed = "Deleting it removes your name, email address and phone number.";
        var signIn = publicBaseUrl + "/sign-in";
        var subject = headerValue("Your account at " + studio.name() + " will be deleted on " + date);
        var text = """
                Hello %s,

                %s

                %s.

                %s

                Sign in: %s

                %s

                %s
                """.formatted(plain(name), plain(why), sentence, removed, signIn, questions(), footerText());
        return email(
                subject,
                text,
                "Your account will be deleted",
                List.of(
                        paragraph("Hello " + name + ","),
                        paragraph(why),
                        paragraph(sentence + "."),
                        paragraph(removed),
                        button("Sign in", signIn),
                        layout.contactParagraph(questions())));
    }

    /** The booking, the cancel-by time and how to reach the studio; nothing else (FR-94, AC-18.9). */
    private RenderedEmail bookingConfirmed(Map<String, String> payload) {
        return booked(payload, "Booking confirmed", "Your seat is confirmed.");
    }

    /** That the seat is theirs, the class, and until when it can be given up (FR-48, AC-28.1). */
    private RenderedEmail seatPromoted(Map<String, String> payload) {
        return booked(payload, "You have a seat", "A seat came free and it’s yours: you’re booked from the waitlist.");
    }

    /**
     * What a seat's email says about cancelling (AC-18.1, AC-28.1, FR-32), judged when it is sent: a retry can leave
     * hours after the booking, and a deadline in the past would read as a chance to cancel. Cancelling at exactly the
     * cancel-by time is still allowed (RULE-04).
     */
    private String cancellingBy(Instant startAt, Instant cancelBy) {
        var now = clock.instant();
        if (!now.isAfter(cancelBy)) {
            return "Cancel online until " + studioTime.display(cancelBy) + ".";
        }
        if (!now.isBefore(startAt)) {
            return "This booking can’t be cancelled online.";
        }
        return "This class starts in less than 24 hours, so this booking can’t be cancelled online. Call the studio on "
                + plain(studio.phone()) + " if you can’t come.";
    }

    /** A seat that is the reader's: what happened, the class, and what can still be done about it. */
    private RenderedEmail booked(Map<String, String> payload, String heading, String sentence) {
        var name = payload.getOrDefault("name", "");
        var title = payload.getOrDefault("classTitle", "");
        var teacher = payload.getOrDefault("teacherName", "");
        var startAt = Instant.parse(payload.getOrDefault("startAt", ""));
        var when = studioTime.display(startAt);
        var cancelling = cancellingBy(startAt, Instant.parse(payload.getOrDefault("cancelBy", "")));
        var myBookings = publicBaseUrl + "/my/bookings";
        var subject = headerValue(heading + ": " + title + ", " + when);
        var text = """
                Hello %s,

                %s

                %s
                %s
                Teacher: %s

                %s

                My bookings: %s

                %s

                %s
                """.formatted(
                        plain(name),
                        sentence,
                        plain(title),
                        when,
                        plain(teacher),
                        cancelling,
                        myBookings,
                        questions(),
                        footerText());
        return email(
                subject,
                text,
                heading,
                List.of(
                        paragraph("Hello " + name + ","),
                        paragraph(sentence),
                        classDetails(title, when, teacher),
                        layout.contactParagraph(cancelling),
                        button("See my bookings", myBookings),
                        layout.contactParagraph(questions())));
    }

    /** The same words whoever cancelled: the class, and how to reach the studio (FR-49, FR-94). */
    private RenderedEmail bookingCancelled(Map<String, String> payload) {
        return classNotice(payload, "Booking cancelled", "Your booking has been cancelled.", "");
    }

    /**
     * To someone who was still waiting when the waitlist closed (FR-50, AC-29.1). A seat may be free all the same, so
     * it leads to the class page (OI-M3).
     */
    private RenderedEmail waitlistClosed(Map<String, String> payload) {
        var classId = payload.getOrDefault("classId", "");
        return classNotice(
                payload,
                "No seat came free",
                "No seat came free before the waitlist closed. If one is free now, you can book it on the class page.",
                classId.isEmpty() ? "" : publicBaseUrl + "/classes/" + classId);
    }

    /** To the booked and the waiting alike (FR-51, AC-31.1). */
    private RenderedEmail classCancelled(Map<String, String> payload) {
        return classNotice(payload, "Class cancelled", "The studio has cancelled this class.", "");
    }

    /** To the address held until now (FR-85). The one email about everything a closure cancels (FR-49). */
    private RenderedEmail accountClosed(Map<String, String> payload) {
        var name = payload.getOrDefault("name", "");
        var subject = headerValue("Your account at " + studio.name() + " is closed");
        var closed = "Your account at " + studio.name() + " is closed. Your name, email address and phone number have"
                + " been removed from it, and any booking or waitlist place for a class that hadn’t started is"
                + " cancelled.";
        var again = "You can sign up again with this email address whenever you like, with no history.";
        var unexpected = "If you didn’t expect this, call the studio straight away on " + studio.phone() + ".";
        var text = """
                Hello %s,

                %s

                %s

                %s

                %s

                %s
                """.formatted(plain(name), plain(closed), again, unexpected, questions(), footerText());
        return email(
                subject,
                text,
                "Account closed",
                List.of(
                        paragraph("Hello " + name + ","),
                        paragraph(closed),
                        paragraph(again),
                        paragraph(unexpected),
                        layout.contactParagraph(questions())));
    }

    /**
     * One sentence about one class, and how to reach the studio; nothing else (FR-94).
     *
     * @param classPage where the button leads, empty for no button
     */
    private RenderedEmail classNotice(Map<String, String> payload, String heading, String sentence, String classPage) {
        var name = payload.getOrDefault("name", "");
        var title = payload.getOrDefault("classTitle", "");
        var teacher = payload.getOrDefault("teacherName", "");
        var when = studioTime.display(Instant.parse(payload.getOrDefault("startAt", "")));
        var subject = headerValue(heading + ": " + title + ", " + when);
        var link = classPage.isEmpty() ? "" : "\nClass page: " + classPage + "\n";
        var text = """
                Hello %s,

                %s

                %s
                %s
                Teacher: %s
                %s
                %s

                %s
                """.formatted(
                        plain(name), sentence, plain(title), when, plain(teacher), link, questions(), footerText());
        var blocks = new ArrayList<>(
                List.of(paragraph("Hello " + name + ","), paragraph(sentence), classDetails(title, when, teacher)));
        if (!classPage.isEmpty()) {
            blocks.add(button("Open the class page", classPage));
        }
        blocks.add(layout.contactParagraph(questions()));
        return email(subject, text, heading, blocks);
    }

    private RenderedEmail email(String subject, String text, String heading, List<String> blocks) {
        return new RenderedEmail(subject, text, layout.document(subject, heading, blocks));
    }

    private String questions() {
        return "Questions? Call " + plain(studio.phone()) + " or write to " + plain(studio.email()) + ".";
    }

    /** "a Teacher" or "an Admin" (the label is a fixed word chosen by the server, never user input). */
    private static String articleFor(String roleLabel) {
        var label = roleLabel.strip();
        var article = !label.isEmpty() && "AEIOUaeiou".indexOf(label.charAt(0)) >= 0 ? "an " : "a ";
        return article + label;
    }

    String footerText() {
        return layout.footerText();
    }

    String footerHtml() {
        return layout.footerHtml();
    }

    /** Header values never contain CR or LF (header injection). */
    static String headerValue(String value) {
        return value.replaceAll("[\\r\\n\\p{Cntrl}]+", " ").strip();
    }

    private static String plain(String value) {
        return value.replaceAll("[\\r\\n]+", " ").strip();
    }
}
