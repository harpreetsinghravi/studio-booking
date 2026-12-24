package com.example.studiobooking.notifications;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.studio.StudioInfo;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Hostile input in every interpolated value (threat T-4, ADR-005 §3): HTML is escaped, headers have no CR or LF. */
class EmailRendererTest {

    private final EmailRenderer renderer = new EmailRenderer(new StudioInfo(
            "Fig Street Pottery",
            List.of("41 Fig Street", "Brooklyn, NY 11201"),
            "(212) 555-0147",
            "hello@example.com",
            "America/New_York"));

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
        assertThat(email.html()).contains("<a href=\"http://localhost:8080/set-password#token=abc_DEF-123\">");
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
        var hostile = new EmailRenderer(new StudioInfo(
                "Fig\r\nBcc: attacker@example.com", List.of("1 Fig St"), "555-0100", "hello@example.com", "UTC"));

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
                .contains("<a href=\"http://localhost:8080/set-password#token=abc_DEF-123\">")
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
            var mail = renderer.render(template, Map.of("link", "https://studio.example/set-password#token=abc"));

            var title = org.springframework.web.util.HtmlUtils.htmlEscape(mail.subject());
            assertThat(mail.html())
                    .as(template.name())
                    .startsWith("<!doctype html>\n<html lang=\"en\">")
                    .contains("<title>" + title + "</title>")
                    .endsWith("</body>\n</html>\n");
        }
    }
}
