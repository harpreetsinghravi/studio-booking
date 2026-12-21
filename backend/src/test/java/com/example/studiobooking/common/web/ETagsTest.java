package com.example.studiobooking.common.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.common.error.PreconditionFailedException;
import com.example.studiobooking.common.error.PreconditionRequiredException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ETagsTest {

    @Test
    void formatsVersionAsStrongETag() {
        assertThat(ETags.of(3)).isEqualTo("\"3\"");
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"7\"", "W/\"7\"", " \"7\" "})
    void parsesStrongAndWeakETags(String ifMatch) {
        assertThat(ETags.requireVersion(ifMatch)).isEqualTo(7);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "  "})
    void missingIfMatchIsPreconditionRequired(String ifMatch) {
        assertThatThrownBy(() -> ETags.requireVersion(ifMatch)).isInstanceOf(PreconditionRequiredException.class);
        assertThatThrownBy(() -> ETags.requireVersion(null)).isInstanceOf(PreconditionRequiredException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"7", "\"abc\"", "\"\"", "*"})
    void malformedIfMatchIsPreconditionFailed(String ifMatch) {
        assertThatThrownBy(() -> ETags.requireVersion(ifMatch)).isInstanceOf(PreconditionFailedException.class);
    }
}
