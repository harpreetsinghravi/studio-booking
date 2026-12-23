package com.example.studiobooking.common.validation;

/**
 * Trimming as the browser does it. {@link String#strip()} keeps the no-break spaces (U+00A0, U+2007, U+202F) and the
 * byte order mark, which the forms' {@code trim()} removes: the two sides would then count different text.
 */
public final class UnicodeSpaces {

    private UnicodeSpaces() {}

    /** The text without any Unicode space or line break at either end. Characters inside it are untouched. */
    public static String trim(String text) {
        int start = 0;
        int end = text.length();
        // Every space is in the Basic Multilingual Plane, so walking chars never splits a code point.
        while (start < end && isSpace(text.charAt(start))) {
            start++;
        }
        while (end > start && isSpace(text.charAt(end - 1))) {
            end--;
        }
        return text.substring(start, end);
    }

    private static boolean isSpace(char c) {
        return Character.isWhitespace(c) || Character.isSpaceChar(c) || c == '\uFEFF';
    }
}
