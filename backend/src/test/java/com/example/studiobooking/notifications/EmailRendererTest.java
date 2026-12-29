package com.example.studiobooking.notifications;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.studio.StudioInfo;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Hostile input in every interpolated value (threat T-4, ADR-005 §3): HTML is escaped, headers have no CR or LF. */
class EmailRendererTest {

    private static final String MY_BOOKINGS = "https://studio.example/my/bookings";

    /** Before every cancel-by time used here. */
    private final EmailRenderer renderer = rendererAt("2027-01-04T15:00:00Z");

    private static EmailRenderer rendererAt(String now) {
        return new EmailRenderer(
                new StudioInfo(
                        "Fig Street Pottery",
                        List.of("41 Fig Street", "Brooklyn, NY 11201"),
                        "(212) 555-0147",
                        "hello@example.com",
                        "America/New_York"),
                new StudioTime(ZoneId.of("America/New_York")),
                Clock.fixed(Instant.parse(now), ZoneOffset.UTC),
                "https://studio.example/");
    }

    /** What a reader of the HTML sees: the tags that only style or link are taken out. */
    private static String read(String html) {
        return html.replaceAll("</?(span|a)\\b[^>]*>", "");
    }

    @Test
    @DisplayName("AC-03.1 the set-password email carries the link, the 72-hour lifetime and the studio footer")
    void should_renderSetPassword() {
        var email = renderer.render(
                EmailTemplate.SET_PASSWORD,
                Map.of(
                        "name", "Mira Chen",
                        "roleLabel", "Teacher",
                        "link", "http://localhost:8080/set-password#token=abc_DEF-123",
                        "validHours", "72"));

        assertThat(email.subject()).isEqualTo("Set your password for Fig Street Pottery");
        assertThat(email.text())
                .contains("Hello Mira Chen,")
                .contains("as a Teacher")
                .contains("http://localhost:8080/set-password#token=abc_DEF-123")
                .contains("72 hours")
                .contains("Fig Street Pottery\n41 Fig Street\nBrooklyn, NY 11201");
        assertThat(email.html()).contains("<a href=\"http://localhost:8080/set-password#token=abc_DEF-123\"");
    }

    @Test
    @DisplayName("T-4 an Admin is introduced with 'an', not 'a'")
    void should_useTheRightArticle() {
        var email = renderer.render(
                EmailTemplate.SET_PASSWORD, Map.of("name", "Olu", "roleLabel", "Admin", "link", "http://x/y"));

        assertThat(email.text()).contains("as an Admin");
    }

    @Test
    @DisplayName("T-4 HTML in a name or link is escaped in the HTML part")
    void should_escapeHtml() {
        var email = renderer.render(
                EmailTemplate.SET_PASSWORD,
                Map.of(
                        "name", "<script>alert(1)</script> & \"Co\"",
                        "roleLabel", "Teacher",
                        "link", "http://x/y\"><img src=x onerror=alert(1)>",
                        "validHours", "72"));

        assertThat(email.html())
                .doesNotContain("<script>")
                .doesNotContain("<img")
                .contains("&lt;script&gt;")
                .contains("&amp;")
                .contains("&quot;Co&quot;");
    }

    @Test
    @DisplayName("T-4 the subject never contains CR or LF, whatever the studio name holds")
    void should_keepHeadersFreeOfLineBreaks() {
        var hostile = new EmailRenderer(
                new StudioInfo(
                        "Fig\r\nBcc: attacker@example.com",
                        List.of("1 Fig St"),
                        "555-0100",
                        "hello@example.com",
                        "UTC"),
                new StudioTime(ZoneId.of("UTC")),
                Clock.systemUTC(),
                "http://x");

        var email = hostile.render(EmailTemplate.SET_PASSWORD, Map.of("name", "A", "link", "http://x"));

        assertThat(email.subject()).doesNotContain("\r").doesNotContain("\n");
        assertThat(EmailRenderer.headerValue("a\r\nb\u0000c")).isEqualTo("a b c");
    }

    @Test
    @DisplayName("T-4 a CR or LF in a name can't start a new line of the plain-text greeting")
    void should_flattenLineBreaksInPlainText() {
        var email = renderer.render(
                EmailTemplate.SET_PASSWORD,
                Map.of("name", "Mira\r\nClick here: http://evil.example", "link", "http://x"));

        assertThat(email.text()).contains("Hello Mira Click here: http://evil.example,");
    }

    @Test
    @DisplayName("AC-06.1 the reset email carries the link, the 60-minute lifetime and the studio footer, escaped")
    void should_renderResetPassword() {
        var email = renderer.render(
                EmailTemplate.RESET_PASSWORD,
                Map.of(
                        "name", "Ana <b>Ruiz</b>",
                        "link", "http://localhost:8080/set-password#token=abc_DEF-123",
                        "validMinutes", "60"));

        assertThat(email.subject()).isEqualTo("Reset your password for Fig Street Pottery");
        assertThat(email.text())
                .contains("http://localhost:8080/set-password#token=abc_DEF-123")
                .contains("60 minutes")
                .contains("41 Fig Street");
        assertThat(email.html())
                .contains("<a href=\"http://localhost:8080/set-password#token=abc_DEF-123\"")
                .contains("Ana &lt;b&gt;Ruiz&lt;/b&gt;")
                .doesNotContain("<b>");
    }

    @Test
    @DisplayName("AC-15.1 the sign-up email asks for a password: link, 24 hours, single use, footer, and no name")
    void should_renderConfirmEmail() {
        var mail = renderer.render(
                EmailTemplate.CONFIRM_EMAIL,
                Map.of(
                        "link", "https://studio.example/set-password#token=abc",
                        "validHours", "24",
                        "name", "Visit http://evil.example"));

        assertThat(mail.subject()).startsWith("Choose your password for ");
        assertThat(mail.text())
                .contains("Someone used this address to sign up at", "Choose a password to finish", "used once")
                .contains("nobody can use the account without this link");
        assertThat(mail.html()).contains(">Choose your password</a>", "nobody can use the account");
        assertThat(mail.text())
                .contains("https://studio.example/set-password#token=abc", "24 hours", renderer.footerText())
                .doesNotContain("evil");
        assertThat(mail.html())
                .contains("href=\"https://studio.example/set-password#token=abc\"", renderer.footerHtml())
                .doesNotContain("evil");
    }

    @Test
    @DisplayName("A-03 every email's HTML is a document that names its language and, as its title, its subject")
    void should_declareLanguageAndTitle() {
        for (var template : EmailTemplate.values()) {
            // Every payload has its link or its times; a template ignores the rest.
            var payload = new java.util.HashMap<>(booking("2027-01-04T15:00:00Z", "Pinch pots"));
            payload.put("link", "https://studio.example/set-password#token=abc");
            payload.put("deletionDueAt", "2029-01-31T08:00:00Z");
            var mail = renderer.render(template, payload);

            var title = org.springframework.web.util.HtmlUtils.htmlEscape(mail.subject());
            assertThat(mail.html())
                    .as(template.name())
                    .startsWith("<!doctype html>\n<html lang=\"en\">")
                    .contains("<title>" + title + "</title>")
                    .endsWith("</body>\n</html>\n");
        }
    }

    @Test
    @DisplayName("FR-48 AC-28.1 the promotion email says the seat is theirs and until when to cancel")
    void should_renderThePromotion() {
        var email = renderer.render(
                EmailTemplate.SEAT_PROMOTED,
                Map.of(
                        "name", "Ana Ruiz",
                        "classTitle", "Wheel throwing basics",
                        "teacherName", "Mira Chen",
                        "startAt", "2027-01-12T23:30:00Z",
                        "cancelBy", "2027-01-11T23:30:00Z"));

        assertThat(email.subject()).isEqualTo("You have a seat: Wheel throwing basics, Tue 12 Jan 2027, 6:30 PM EST");
        assertThat(email.text()).isEqualTo("""
                Hello Ana Ruiz,

                A seat came free and it’s yours: you’re booked from the waitlist.

                Wheel throwing basics
                Tue 12 Jan 2027, 6:30 PM EST
                Teacher: Mira Chen

                Cancel online until Mon 11 Jan 2027, 6:30 PM EST.

                My bookings: https://studio.example/my/bookings

                Questions? Call (212) 555-0147 or write to hello@example.com.

                Fig Street Pottery
                41 Fig Street
                Brooklyn, NY 11201
                """);
        assertThat(read(email.html())).contains("Cancel online until Mon 11 Jan 2027, 6:30 PM EST.");
    }

    /** A payload with everything any template reads; each ignores the rest. */
    private static Map<String, String> everything() {
        var payload = new java.util.HashMap<>(booking("2027-01-04T15:00:00Z", "Pinch pots"));
        payload.put("link", "https://studio.example/set-password#token=abc");
        payload.put("classId", "0192f0a0-0000-7000-8000-000000000002");
        payload.put("deletionDueAt", "2029-01-31T08:00:00Z");
        return payload;
    }

    @ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(EmailTemplate.class)
    @DisplayName("OI-H4 one layout: name, serif heading, phone, footer, a readable width and nothing loaded from afar")
    void should_shareOneLayout(EmailTemplate template) {
        var mail = renderer.render(template, everything());

        assertThat(mail.html())
                .contains("max-width:560px")
                .containsPattern("color:#a8452a;\">Fig Street Pottery</p>\n<h1 style=\"[^\"]*Georgia[^\"]*\">")
                .containsOnlyOnce("<h1 ")
                .contains(">(212) 555-0147</a>")
                .contains(renderer.footerHtml())
                .doesNotContain("<img", "<link", "<script", "<style", "url(", "@import", "src=");
        assertThat(mail.text()).contains("(212) 555-0147").contains(renderer.footerText());
    }

    @ParameterizedTest
    @CsvSource({
        "SET_PASSWORD, https://studio.example/set-password#token=abc",
        "RESET_PASSWORD, https://studio.example/set-password#token=abc",
        "CONFIRM_EMAIL, https://studio.example/set-password#token=abc",
        "WAITLIST_CLOSED, https://studio.example/classes/0192f0a0-0000-7000-8000-000000000002"
    })
    @DisplayName("OI-H4 one button, with the address it leads to written below it and in the plain text")
    void should_showTheAddressBelowTheButton(EmailTemplate template, String link) {
        var mail = renderer.render(template, everything());

        assertThat(mail.html())
                .containsOnlyOnce("display:inline-block;")
                .containsSubsequence("<a href=\"" + link + "\"", "</a></p>\n<p ", ">" + link + "</p>");
        assertThat(mail.text()).contains(link);
    }

    @ParameterizedTest
    @CsvSource({
        "SET_PASSWORD, 'If you weren’t expecting this, ignore this email: nothing happens until the link is used.'",
        "RESET_PASSWORD, 'If it wasn’t you, ignore this email: your password stays as it is.'",
        "CONFIRM_EMAIL, 'If it wasn’t you, ignore this email: nobody can use the account without this link.'"
    })
    @DisplayName("OI-H4 what to do with an unexpected email is its own paragraph")
    void should_setTheUnexpectedApart(EmailTemplate template, String sentence) {
        var mail = renderer.render(template, everything());

        assertThat(mail.text()).contains("\n\n" + sentence + "\n\n");
        assertThat(mail.html()).contains(">" + sentence + "</p>");
    }

    @Test
    @DisplayName("OI-M3 'No seat came free' says a seat may be free now and leads to the class page, in both parts")
    void should_leadToTheClassPage() {
        var mail = renderer.render(EmailTemplate.WAITLIST_CLOSED, everything());
        var page = "https://studio.example/classes/0192f0a0-0000-7000-8000-000000000002";
        var sentence =
                "No seat came free before the waitlist closed. If one is free now, you can book it on the class page.";

        assertThat(mail.text()).contains(sentence, "Class page: " + page);
        assertThat(mail.html()).contains(sentence, ">Open the class page</a>", "href=\"" + page + "\"");
    }

    private static Map<String, String> booking(String bookedAt, String title) {
        return Map.of(
                "name", "Ana Ruiz",
                "classTitle", title,
                "teacherName", "Mira Chen",
                "startAt", "2027-01-16T15:00:00Z",
                "bookedAt", bookedAt,
                "cancelBy", "2027-01-15T15:00:00Z");
    }

    @Test
    @DisplayName("AC-18.1 AC-18.9 the confirmation holds the class, teacher, cancel-by time, contacts and footer only")
    void should_renderBookingConfirmed() {
        var email = renderer.render(EmailTemplate.BOOKING_CONFIRMED, booking("2027-01-04T15:00:00Z", "Pinch pots"));

        assertThat(email.subject()).isEqualTo("Booking confirmed: Pinch pots, Sat 16 Jan 2027, 10:00 AM EST");
        assertThat(email.text()).isEqualTo("""
                Hello Ana Ruiz,

                Your seat is confirmed.

                Pinch pots
                Sat 16 Jan 2027, 10:00 AM EST
                Teacher: Mira Chen

                Cancel online until Fri 15 Jan 2027, 10:00 AM EST.

                My bookings: https://studio.example/my/bookings

                Questions? Call (212) 555-0147 or write to hello@example.com.

                Fig Street Pottery
                41 Fig Street
                Brooklyn, NY 11201
                """);
        assertThat(read(email.html()))
                .contains("Cancel online until Fri 15 Jan 2027, 10:00 AM EST.")
                .contains("Fig Street Pottery<br>41 Fig Street<br>Brooklyn, NY 11201");
    }

    @ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(
            value = EmailTemplate.class,
            names = {"BOOKING_CONFIRMED", "SEAT_PROMOTED"})
    @DisplayName("FR-32 the deadline is shown until it passes, the second itself included, and never after")
    void should_neverShowADeadlineThatPassed(EmailTemplate template) {
        var payload = booking("2027-01-04T15:00:00Z", "Pinch pots");
        var atTheLine = rendererAt("2027-01-15T15:00:00Z").render(template, payload);
        var late = rendererAt("2027-01-15T15:00:01Z").render(template, payload);

        assertThat(atTheLine.text()).contains("Cancel online until Fri 15 Jan 2027, 10:00 AM EST.");
        assertThat(late.text())
                .contains("This class starts in less than 24 hours, so this booking can’t be cancelled online.")
                .contains("Call the studio on (212) 555-0147 if you can’t come.")
                .contains("My bookings: " + MY_BOOKINGS)
                .doesNotContain("Cancel online until", "Fri 15 Jan");
        assertThat(late.html())
                .contains(">(212) 555-0147</a> if you can’t come.")
                .doesNotContain("Cancel online until", "Fri 15 Jan");
    }

    @Test
    @DisplayName("FR-32 an email that leaves after the class started doesn't say it is still to start")
    void should_notSayAStartedClassIsToCome() {
        var mail = rendererAt("2027-01-16T15:00:00Z")
                .render(EmailTemplate.BOOKING_CONFIRMED, booking("2027-01-16T14:00:00Z", "Pinch pots"));

        assertThat(mail.text())
                .contains("\n\nThis booking can’t be cancelled online.\n\n")
                .doesNotContain("starts in less than", "Cancel online until");
    }

    @ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(
            value = EmailTemplate.class,
            names = {"BOOKING_CONFIRMED", "SEAT_PROMOTED"})
    @DisplayName("FR-94 a seat's email has one button to My bookings, after what it says about cancelling")
    void should_leadToMyBookings(EmailTemplate template) {
        var mail = renderer.render(template, everything());

        assertThat(mail.html())
                .containsOnlyOnce("display:inline-block;")
                .containsSubsequence(
                        "Cancel online until",
                        "<a href=\"" + MY_BOOKINGS + "\"",
                        ">See my bookings</a></p>\n<p ",
                        ">" + MY_BOOKINGS + "</p>",
                        "Questions?");
        assertThat(mail.text()).contains("EST.\n\nMy bookings: " + MY_BOOKINGS + "\n\nQuestions?");
    }

    @ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(EmailTemplate.class)
    @DisplayName("every email declares the light colour scheme and makes the phone number a call link")
    void should_declareLightAndLinkThePhone(EmailTemplate template) {
        var mail = renderer.render(template, everything());

        assertThat(mail.html())
                .contains(
                        "<meta name=\"color-scheme\" content=\"light\">",
                        "<meta name=\"supported-color-schemes\" content=\"light\">")
                .contains(
                        "<a href=\"tel:+12125550147\" style=\"color:#a8452a;white-space:nowrap;\">(212) 555-0147</a>");
        assertThat(mail.text()).doesNotContain("tel:");
    }

    @Test
    @DisplayName("a time of day and its zone never wrap apart, in the class details and in the sentence")
    void should_keepTimesUnbroken() {
        var mail = renderer.render(EmailTemplate.BOOKING_CONFIRMED, everything());

        assertThat(mail.html())
                .contains("Sat 16 Jan 2027, <span style=\"white-space:nowrap;\">10:00 AM EST</span><br>")
                .contains("until Fri 15 Jan 2027, <span style=\"white-space:nowrap;\">10:00 AM EST</span>.");
        assertThat(mail.subject()).doesNotContain("<span");
    }

    @ParameterizedTest
    @CsvSource({
        "(212) 555-0147, tel:+12125550147",
        "1-212-555-0147, tel:+12125550147",
        "+44 20 7946 0000, tel:+442079460000",
        "555-0100, tel:5550100",
        "'\"><img src=x> 555-0100', tel:5550100"
    })
    @DisplayName("T-4 the phone's address holds digits only, whatever the setting holds")
    void should_dialDigitsOnly(String phone, String address) {
        assertThat(EmailLayout.dialled(phone)).isEqualTo(address);
    }

    @Test
    @DisplayName("T-4 a hostile phone setting stays escaped in the link's text")
    void should_escapeThePhone() {
        var layout = new EmailLayout(
                new StudioInfo("Fig", List.of("1 Fig St"), "<img> 555-0100", "hello@example.com", "UTC"));

        assertThat(layout.contactParagraph("Call <img> 555-0100."))
                .contains("href=\"tel:5550100\"", ">&lt;img&gt; 555-0100</a>.")
                .doesNotContain("<img");
    }

    @Test
    @DisplayName("T-4 a hostile title breaks neither the subject header nor the HTML")
    void should_neutraliseAHostileTitle() {
        var email = renderer.render(
                EmailTemplate.BOOKING_CONFIRMED, booking("2027-01-04T15:00:00Z", "<b>Pots</b>\r\nBcc: x@example.com"));

        assertThat(email.subject()).doesNotContain("\r").doesNotContain("\n");
        assertThat(email.html()).doesNotContain("<b>").contains("&lt;b&gt;");
    }

    @Test
    @DisplayName("FR-49 FR-94 the cancellation email names the class and the studio, and nothing else")
    void should_renderTheCancellation() {
        var email = renderer.render(
                EmailTemplate.BOOKING_CANCELLED,
                java.util.Map.of(
                        "name", "Ana Ruiz",
                        "classTitle", "<Pinch> pots",
                        "teacherName", "Mira Chen",
                        "startAt", "2027-01-16T15:00:00Z"));

        assertThat(email.subject()).isEqualTo("Booking cancelled: <Pinch> pots, Sat 16 Jan 2027, 10:00 AM EST");
        assertThat(email.text()).isEqualTo("""
                Hello Ana Ruiz,

                Your booking has been cancelled.

                <Pinch> pots
                Sat 16 Jan 2027, 10:00 AM EST
                Teacher: Mira Chen

                Questions? Call (212) 555-0147 or write to hello@example.com.

                Fig Street Pottery
                41 Fig Street
                Brooklyn, NY 11201
                """);
        assertThat(email.html())
                .contains("Your booking has been cancelled.")
                .contains("&lt;Pinch&gt; pots")
                .doesNotContain("<Pinch>")
                .doesNotContain("display:inline-block;", "My bookings");
    }

    @Test
    @DisplayName("FR-50 AC-29.1 the 'no seat' email names the class and says the waitlist has closed")
    void should_renderNoSeat() {
        var email = renderer.render(EmailTemplate.WAITLIST_CLOSED, classPayload());

        assertThat(email.subject()).startsWith("No seat came free: Pinch pots, Sat 16 Jan 2027");
        assertThat(email.text())
                .contains(
                        "No seat came free before the waitlist closed. If one is free now, you can book it on the class page.")
                .contains("Teacher: Mira Chen")
                .contains("(212) 555-0147")
                .contains("41 Fig Street");
    }

    @Test
    @DisplayName("FR-51 AC-31.1 the 'Class cancelled' email names the class, with hostile input escaped")
    void should_renderClassCancelled() {
        var email = renderer.render(EmailTemplate.CLASS_CANCELLED, classPayload());

        assertThat(email.subject()).startsWith("Class cancelled: Pinch pots, Sat 16 Jan 2027");
        assertThat(email.text())
                .contains("The studio has cancelled this class.")
                .contains("Hello <b>Ana</b>,");
        assertThat(email.html()).contains("Hello &lt;b&gt;Ana&lt;/b&gt;,").doesNotContain("<b>Ana");
    }

    private static Map<String, String> classPayload() {
        return Map.of(
                "name", "<b>Ana</b>",
                "classTitle", "Pinch pots",
                "teacherName", "Mira Chen",
                "startAt", "2027-01-16T15:00:00Z");
    }

    @ParameterizedTest
    @CsvSource(
            delimiter = '|',
            value = {
                "WAITLIST_CLOSED | 2027-01-16T15:00:00Z | Sat 16 Jan 2027, 10:00 AM EST",
                "WAITLIST_CLOSED | 2027-07-17T14:00:00Z | Sat 17 Jul 2027, 10:00 AM EDT",
                "CLASS_CANCELLED | 2027-01-16T15:00:00Z | Sat 16 Jan 2027, 10:00 AM EST",
                "CLASS_CANCELLED | 2027-07-17T14:00:00Z | Sat 17 Jul 2027, 10:00 AM EDT"
            })
    @DisplayName("FR-95 the class notices show the start in studio time with its zone, winter and summer")
    void should_showStudioTimeAndZone(EmailTemplate template, String startAt, String shown) {
        var email = renderer.render(
                template,
                Map.of("name", "Ana Ruiz", "classTitle", "Pinch pots", "teacherName", "Mira Chen", "startAt", startAt));

        assertThat(email.subject()).endsWith(": Pinch pots, " + shown);
        assertThat(email.text()).contains(shown);
        assertThat(email.html()).contains(shown);
    }

    @Test
    @DisplayName("FR-85 the account-closed email says what happened, with the name escaped and no link")
    void should_renderTheClosure() {
        var email = renderer.render(EmailTemplate.ACCOUNT_CLOSED, Map.of("name", "Ana <Ruiz>"));

        assertThat(email.subject()).startsWith("Your account at ").endsWith(" is closed");
        assertThat(email.text())
                .contains(
                        "Hello Ana <Ruiz>,",
                        "is closed.",
                        "sign up again with this email address whenever you like, with no history.",
                        "If you didn’t expect this, call the studio straight away on (212) 555-0147.")
                .doesNotContain("#token=");
        assertThat(email.html()).contains("Ana &lt;Ruiz&gt;").doesNotContain("<Ruiz>", "#token=");
    }

    @Test
    @DisplayName("AC-39.1 the warning holds the sentence word for word, with the studio's date and a way to sign in")
    void should_warnWithTheDate() {
        var email = renderer.render(
                EmailTemplate.DELETION_WARNING, Map.of("name", "Ana <Ruiz>", "deletionDueAt", "2029-01-31T08:00:00Z"));

        var sentence = "Your account will be deleted on Wed 31 Jan 2029 unless you sign in or book a class";
        org.assertj.core.api.Assertions.assertThat(email.text()).contains(sentence, "/sign-in", "Ana <Ruiz>");
        org.assertj.core.api.Assertions.assertThat(email.html())
                .contains(sentence, "Ana &lt;Ruiz&gt;")
                .doesNotContain("Ana <Ruiz>");
    }

    @Test
    @DisplayName("FR-24 the link to a new address names nobody and says it is used by choice")
    void should_askToConfirmANewAddress() {
        var email = renderer.render(
                EmailTemplate.CONFIRM_EMAIL,
                Map.of("link", "https://studio.example/confirm-email#token=abc", "validHours", "24", "changeOf", "x"));

        org.assertj.core.api.Assertions.assertThat(email.subject()).startsWith("Confirm your new email address");
        org.assertj.core.api.Assertions.assertThat(email.text())
                .contains("https://studio.example/confirm-email#token=abc", "24 hours", "nothing changes")
                .doesNotContain("sign up", "password", "deleted");
    }

    @Test
    @DisplayName("The sign-up email says that an unused sign-up is deleted after 7 days")
    void should_sayThatAnUnusedSignUpGoes() {
        var email = renderer.render(
                EmailTemplate.CONFIRM_EMAIL, Map.of("link", "https://studio.example/set-password#token=abc"));

        org.assertj.core.api.Assertions.assertThat(email.text()).contains("deleted after 7 days");
        org.assertj.core.api.Assertions.assertThat(email.html()).contains("deleted after 7 days");
    }
}
