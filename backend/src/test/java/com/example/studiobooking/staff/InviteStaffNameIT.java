package com.example.studiobooking.staff;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.client.RestTestClient;

/** What counts as a staff name (AC-03.5, contract PersonName): something to read, at most 100 characters. */
@HttpIntegrationTest
@TestPropertySource(properties = "app.login.ip-limit=100000")
class InviteStaffNameIT {

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    private ApiSession admin;

    @BeforeEach
    void signIn() {
        var email = TestAccounts.uniqueEmail("admin");
        accounts.active(email, "Olu Adeyemi", Role.ADMIN);
        admin = new ApiSession(client);
        admin.login(email, TestAccounts.PASSWORD);
    }

    private ApiSession.Answer invite(String name) {
        return admin.post(
                "/api/v1/admin/staff-accounts",
                Map.of("name", name, "email", TestAccounts.uniqueEmail("name"), "role", "TEACHER"));
    }

    static Stream<Arguments> refused() {
        return Stream.of(
                Arguments.of("zero-width spaces", "\u200B\u200B", "required"),
                Arguments.of("no-break spaces", "\u00A0\u00A0", "required"),
                Arguments.of("ideographic and figure spaces", "\u3000\u2007", "required"),
                Arguments.of("Hangul filler and blank braille", "\u3164\u2800", "required"),
                Arguments.of("joiners and word joiner", "\u200D\u2060\uFEFF", "required"),
                Arguments.of("a combining mark alone", "\u0301", "required"),
                Arguments.of("right-to-left override", "Mira \u202Enehc", "pattern"),
                Arguments.of("an isolate", "\u2067Mira\u2069", "pattern"),
                Arguments.of("a line separator", "Mira\u2028Chen", "pattern"),
                Arguments.of("a C1 control", "Mira\u0085Chen", "pattern"),
                Arguments.of("101 letters", "N".repeat(101), "max-length"),
                Arguments.of("101 emoji", "🏺".repeat(101), "max-length"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("refused")
    @DisplayName("AC-03.5 a name with nothing to read, reordering characters or over 100 characters is refused")
    void should_refuse(String what, String name, String code) {
        var answer = invite(name);

        assertThat(answer.status()).isEqualTo(400);
        var error = answer.json().get("errors").get(0);
        assertThat(error.get("field").asString()).isEqualTo("name");
        assertThat(error.get("code").asString()).isEqualTo(code);
    }

    static Stream<Arguments> accepted() {
        return Stream.of(
                Arguments.of("accents", "Zoë Fernández-Gutiérrez"),
                Arguments.of("combining marks", "Zoe\u0308 Nguye\u0302\u0303n"),
                Arguments.of("apostrophes", "Siobhan O'Brien D\u2019Arcy"),
                Arguments.of("Arabic", "\u0645\u064A\u0631\u0627 \u062A\u0634\u0646"),
                Arguments.of("Hebrew with a right-to-left mark", "\u05DE\u05D9\u05E8\u05D4\u200F (Mira)"),
                Arguments.of("Persian with a zero-width non-joiner", "\u0639\u0644\u06CC\u200C\u0631\u0636\u0627"),
                Arguments.of("Chinese", "\u9648\u7F8E"),
                Arguments.of("emoji joined with zero-width joiners", "Mira 👩\u200D👩\u200D👧"),
                Arguments.of("one letter", "M"),
                Arguments.of("60 emoji", "🏺".repeat(60)),
                Arguments.of("100 emoji", "🏺".repeat(100)),
                Arguments.of("100 letters inside spaces", "  " + "N".repeat(100) + "  "));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("accepted")
    @DisplayName(
            "AC-03.2 real names in any script are accepted and stored as typed (accents composed), counted in characters")
    void should_accept(String what, String name) {
        var answer = invite(name);

        assertThat(answer.status()).as(answer.body()).isEqualTo(201);
        assertThat(answer.json().get("name").asString())
                .isEqualTo(java.text.Normalizer.normalize(name.strip(), java.text.Normalizer.Form.NFC));
    }
}
