package com.example.studiobooking.notifications;

import com.example.studiobooking.studio.StudioInfo;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.web.util.HtmlUtils;

/**
 * The one HTML frame of every email (OI-H4): the studio's name in its brand colour, a serif heading, at most one
 * button with the link's address below it, a readable width and the footer (FR-94). Inline styles only, since mail
 * programs drop style sheets; system fonts and no image, local or remote, so that opening an email tells nobody.
 *
 * <p>Every method escapes what it is given. The blocks it returns are HTML. A time of day never wraps in itself, and
 * the studio's phone number can be pressed to call it.
 */
final class EmailLayout {

    // The site's tokens: paper, slip white, ink, muted ink and terracotta (white on it 5.9:1).
    private static final String PAPER = "#f4ede1";
    private static final String SURFACE = "#fbf7f0";
    private static final String INK = "#2b221c";
    private static final String MUTED = "#5e5148";
    private static final String ACCENT = "#a8452a";

    private static final String SANS = "Arial,Helvetica,sans-serif";
    private static final String SERIF = "Georgia,'Times New Roman',serif";

    /** The time and zone of a shown instant, "10:00 AM EST" (StudioTime.display). */
    private static final Pattern TIME = Pattern.compile("\\d{1,2}:\\d{2} [AP]M [A-Z][A-Za-z0-9+:-]*");

    private static final String NOWRAP = "white-space:nowrap;";

    private final StudioInfo studio;

    EmailLayout(StudioInfo studio) {
        this.studio = studio;
    }

    static String escape(String value) {
        // Only the characters HTML itself gives a meaning; the rest is UTF-8 as written.
        return HtmlUtils.htmlEscape(value, "UTF-8");
    }

    static String paragraph(String text) {
        return block(timesUnbroken(escape(text)));
    }

    /** A paragraph that names the studio's phone number: the number is a link that calls it. */
    String contactParagraph(String text) {
        var html = timesUnbroken(escape(text));
        var phone = studio.phone().strip();
        if (!phone.isEmpty()) {
            html = html.replace(
                    escape(phone),
                    "<a href=\"" + escape(dialled(phone)) + "\" style=\"color:" + ACCENT + ";" + NOWRAP + "\">"
                            + escape(phone) + "</a>");
        }
        return block(html);
    }

    private static String block(String html) {
        return "<p style=\"margin:0 0 16px;\">" + html + "</p>\n";
    }

    private static String timesUnbroken(String html) {
        return TIME.matcher(html).replaceAll("<span style=\"" + NOWRAP + "\">$0</span>");
    }

    /** The number as a tel: address (RFC 3966). Ten digits are a North American number, as the studio's are. */
    static String dialled(String phone) {
        var digits = phone.replaceAll("[^0-9]", "");
        if (phone.startsWith("+")) {
            return "tel:+" + digits;
        }
        if (digits.length() == 10) {
            return "tel:+1" + digits;
        }
        return digits.length() == 11 && digits.startsWith("1") ? "tel:+" + digits : "tel:" + digits;
    }

    /** The class a booking or a waitlist is for: title, start, teacher. */
    static String classDetails(String title, String when, String teacher) {
        return block("<strong>" + escape(title) + "</strong><br>" + timesUnbroken(escape(when)) + "<br>Teacher: "
                + escape(teacher));
    }

    /** The email's one button, and the address it leads to in full. */
    static String button(String label, String link) {
        return "<p style=\"margin:0 0 8px;\"><a href=\"" + escape(link)
                + "\" style=\"display:inline-block;padding:12px 24px;border-radius:4px;background-color:" + ACCENT
                + ";color:#ffffff;font-weight:bold;text-decoration:none;\">" + escape(label) + "</a></p>\n"
                + "<p style=\"margin:0 0 16px;font-size:14px;color:" + MUTED
                + ";word-break:break-all;\">" + escape(link) + "</p>\n";
    }

    /** A whole document: mail readers and screen readers take the language and the name from it (WCAG 3.1.1). */
    String document(String subject, String heading, List<String> blocks) {
        return """
                <!doctype html>
                <html lang="en">
                <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <meta name="color-scheme" content="light">
                <meta name="supported-color-schemes" content="light">
                <title>%s</title>
                </head>
                <body style="margin:0;padding:0;background-color:%s;color:%s;">
                <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0" style="background-color:%s;">
                <tr><td align="center" style="padding:24px 12px;">
                <table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:%s;">
                <tr><td align="left" style="padding:32px 24px;font-family:%s;font-size:16px;line-height:1.5;color:%s;">
                <p style="margin:0 0 24px;font-family:%s;font-size:18px;font-weight:bold;color:%s;">%s</p>
                <h1 style="margin:0 0 24px;font-family:%s;font-size:26px;line-height:1.25;color:%s;">%s</h1>
                %s<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid #d3c5ae;font-size:14px;color:%s;">%s</p>
                </td></tr>
                </table>
                </td></tr>
                </table>
                </body>
                </html>
                """.formatted(
                        escape(subject),
                        PAPER,
                        INK,
                        PAPER,
                        SURFACE,
                        SANS,
                        INK,
                        SERIF,
                        ACCENT,
                        escape(studio.name()),
                        SERIF,
                        INK,
                        escape(heading),
                        String.join("", blocks),
                        MUTED,
                        footerHtml());
    }

    String footerText() {
        return studio.name() + "\n" + String.join("\n", studio.addressLines());
    }

    String footerHtml() {
        return escape(studio.name()) + "<br>"
                + String.join(
                        "<br>",
                        studio.addressLines().stream().map(EmailLayout::escape).toList());
    }
}
