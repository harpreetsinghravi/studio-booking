package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Text the server shows to people is typeset like the pages' own: with a typographic apostrophe. */
class ServerCopyTest {

    private static final Pattern STRAIGHT_APOSTROPHE = Pattern.compile("[A-Za-z]'[a-z]");

    // Fixed word for word by AC-08.7 and the field rules, or never shown to anyone (an internal assertion).
    private static final List<String> EXCEPTIONS =
            List.of("This time doesn't exist on ", "Only a staff account that isn't deactivated yet");

    @Test
    @DisplayName("Messages and email texts use a typographic apostrophe")
    void should_useTypographicApostrophes() throws IOException {
        var found = new ArrayList<String>();
        try (Stream<Path> sources = Files.walk(Path.of("src/main/java"))) {
            for (var source : sources.filter(path -> path.toString().endsWith(".java"))
                    .sorted()
                    .toList()) {
                Files.readAllLines(source, StandardCharsets.UTF_8).stream()
                        .map(String::strip)
                        .filter(line -> !line.startsWith("*") && !line.startsWith("/*") && !line.startsWith("//"))
                        .filter(line -> STRAIGHT_APOSTROPHE.matcher(line).find())
                        .filter(line -> EXCEPTIONS.stream().noneMatch(line::contains))
                        .forEach(line -> found.add(source.getFileName() + ": " + line));
            }
        }

        assertThat(found).isEmpty();
    }
}
