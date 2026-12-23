package com.example.studiobooking.common.validation;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Only characters that can be read count towards a minimum length. */
class MinCharactersTest {

    private record Title(@MinCharacters(3) String value) {}

    private static ValidatorFactory factory;

    @BeforeAll
    static void open() {
        factory = Validation.buildDefaultValidatorFactory();
    }

    @AfterAll
    static void close() {
        factory.close();
    }

    private static boolean accepted(String value) {
        return factory.getValidator().validate(new Title(value)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "a\u200B\u200B", // zero-width spaces
                "a\u00A0\u00A0", // no-break spaces at the end
                "\u202F\u2007a",
                "a\uFEFF\u2060",
                "a \u200B \u200B", // spaces held in place by invisible characters
                "a\u200C\u200D\u200F",
                "a\u3164\u2800", // blank "letters"
                "a\uFE0F\u034F", // selector and joiner draw nothing
                "a \u0301\u0301", // marks with nothing to sit on
                "ab"
            })
    @DisplayName("AC-08.3 invisible characters and outer spaces don't make a short text long enough")
    void should_notCountWhatCannotBeRead(String value) {
        assertThat(accepted(value)).isFalse();
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "abc",
                "a b",
                "\u00A0abc\u00A0",
                "a\u200Cb\u200Dc\u200F",
                "\u0915\u0940\u092E", // Devanagari: the vowel sign is a mark, and it is drawn
                "\u0E01\u0E34\u0E19", // Thai, the same
                "\uD83C\uDFFA\uD83C\uDFFA\uD83C\uDFFA" // three emoji
            })
    @DisplayName("AC-08.3 visible text counts by code point, joiners and marks included")
    void should_countVisibleText(String value) {
        assertThat(accepted(value)).isTrue();
    }
}
