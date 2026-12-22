package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.common.error.RequestValidationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class PasswordPolicyTest {

    private final PasswordPolicy policy = new PasswordPolicy();

    @Test
    @DisplayName("NFR-10 the bundled blocklist holds at least 10,000 entries (OI-6)")
    void should_loadAtLeastTenThousandEntries() {
        assertThat(policy.blocklistSize()).isGreaterThanOrEqualTo(10_000);
    }

    @Test
    @DisplayName("AC-03.3 'password1234567' is refused because it is a common password")
    void should_rejectCommonPassword() {
        assertThatThrownBy(() -> policy.check("newPassword", "password1234567"))
                .isInstanceOf(RequestValidationException.class)
                .satisfies(e -> {
                    var error = ((RequestValidationException) e).errors().getFirst();
                    assertThat(error.field()).isEqualTo("newPassword");
                    assertThat(error.code()).isEqualTo("common-password");
                });
    }

    @Test
    @DisplayName("AC-03.3 the blocklist is compared case-insensitively")
    void should_rejectCommonPasswordInAnyCase() {
        assertThatThrownBy(() -> policy.check("newPassword", "PassWord1234567"))
                .isInstanceOf(RequestValidationException.class);
    }

    @Test
    @DisplayName("AC-03.2 a 15-character password that is not on the blocklist is accepted")
    void should_acceptFifteenCharacters() {
        assertThatCode(() -> policy.check("newPassword", "kiln-glaze-22xq")).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("FR-22 14 characters is too short, 15 is the minimum")
    void should_enforceTheMinimum() {
        assertThatThrownBy(() -> policy.check("newPassword", "a".repeat(14)))
                .isInstanceOf(RequestValidationException.class)
                .satisfies(e -> assertThat(((RequestValidationException) e)
                                .errors()
                                .getFirst()
                                .code())
                        .isEqualTo("min-length"));
        assertThatCode(() -> policy.check("newPassword", "q7#x" + "k".repeat(11)))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("FR-22 65 characters is too long, 64 is the maximum, and characters are counted as code points")
    void should_enforceTheMaximumByCodePoints() {
        assertThatThrownBy(() -> policy.check("newPassword", "q".repeat(65)))
                .isInstanceOf(RequestValidationException.class)
                .satisfies(e -> assertThat(((RequestValidationException) e)
                                .errors()
                                .getFirst()
                                .code())
                        .isEqualTo("max-length"));
        // 64 emoji are 128 UTF-16 units but 64 characters: allowed.
        assertThatCode(() -> policy.check("newPassword", "\uD83C\uDFFA".repeat(64)))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("FR-22 no composition rules: spaces and a single character class are fine")
    void should_applyNoCompositionRules() {
        assertThatCode(() -> policy.check("newPassword", "just some words here"))
                .doesNotThrowAnyException();
        assertThatCode(() -> policy.check("newPassword", "zqzqzqzqzqzqzqzq")).doesNotThrowAnyException();
    }
}
