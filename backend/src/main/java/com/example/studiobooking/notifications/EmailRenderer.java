package com.example.studiobooking.notifications;

import com.example.studiobooking.studio.StudioInfo;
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

    EmailRenderer(StudioInfo studio) {
        this.studio = studio;
    }

    RenderedEmail render(EmailTemplate template, Map<String, String> payload) {
        var email = switch (template) {
            case SET_PASSWORD -> setPassword(payload);
            case RESET_PASSWORD -> resetPassword(payload);
            case CONFIRM_EMAIL -> confirmEmail(payload);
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
