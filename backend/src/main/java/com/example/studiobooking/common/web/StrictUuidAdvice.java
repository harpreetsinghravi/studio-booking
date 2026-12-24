package com.example.studiobooking.common.web;

import java.beans.PropertyEditorSupport;
import java.util.UUID;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.InitBinder;

/**
 * Ids that controllers take as {@link UUID} are whole ones, as the contract says ({@code format: uuid}); anything else answers
 * 400. Spring reads an empty value as "not given", so {@code ?teacherId=} would list every teacher's classes, and
 * {@link UUID#fromString} fills up shortened ids such as {@code 1-1-1-1-1}. An editor and not a converter: after a
 * converter's refusal Spring tries its own, lenient editor.
 */
@ControllerAdvice
class StrictUuidAdvice {

    private static final int LENGTH = 36;

    @InitBinder
    void wholeUuids(WebDataBinder binder) {
        binder.registerCustomEditor(UUID.class, new PropertyEditorSupport() {
            @Override
            public void setAsText(String text) {
                if (text.length() != LENGTH) throw new IllegalArgumentException("Not a UUID");
                setValue(UUID.fromString(text));
            }
        });
    }
}
