package com.example.studiobooking.common.validation;

import java.text.Normalizer;
import org.jspecify.annotations.Nullable;

/**
 * One form for accented letters. "é" can arrive as one character or as "e" and a combining accent (some keyboards and
 * pasted text); they look the same, but a search for one doesn't find the other. Names are stored composed (NFC). Only
 * what is entered now: rows stored before are as they were.
 */
public final class ComposedText {

    private ComposedText() {}

    public static @Nullable String of(@Nullable String text) {
        return text == null ? null : Normalizer.normalize(text, Normalizer.Form.NFC);
    }
}
