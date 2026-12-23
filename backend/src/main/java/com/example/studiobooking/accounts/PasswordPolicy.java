package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.RequestValidationException;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * NIST SP 800-63B-4 / OWASP, FR-22 and NFR-10: 15 to 64 characters (counted as Unicode code points), no
 * composition rules, and no password from the bundled blocklist of common and breached passwords
 * (security/common-passwords.txt; source, licence and filter are in the file header).
 */
@Component
public class PasswordPolicy {

    static final int MIN_LENGTH = 15;
    static final int MAX_LENGTH = 64;

    private final Set<String> common;

    PasswordPolicy() {
        var resource = new ClassPathResource("security/common-passwords.txt");
        try (var reader =
                new BufferedReader(new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8))) {
            common = reader.lines()
                    .map(String::strip)
                    .filter(line -> !line.isEmpty() && !line.startsWith("#"))
                    .map(line -> line.toLowerCase(Locale.ROOT))
                    .collect(Collectors.toUnmodifiableSet());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    int blocklistSize() {
        return common.size();
    }

    /** Throws a 400 field error for {@code field} when the password breaks the policy. */
    void check(String field, String password) {
        violation(password).ifPresent(broken -> {
            throw new RequestValidationException(field, broken.code(), broken.message());
        });
    }

    /** The rule the password breaks, if any: the field-error code and the text shown beside the field. */
    Optional<Violation> violation(String password) {
        var length = password.codePointCount(0, password.length());
        if (length < MIN_LENGTH) {
            return Optional.of(new Violation("min-length", "Use at least " + MIN_LENGTH + " characters"));
        }
        if (length > MAX_LENGTH) {
            return Optional.of(new Violation("max-length", "Use " + MAX_LENGTH + " characters or fewer"));
        }
        if (common.contains(password.toLowerCase(Locale.ROOT))) {
            return Optional.of(
                    new Violation("common-password", "That password is too common. Try a few unrelated words."));
        }
        return Optional.empty();
    }

    record Violation(String code, String message) {}
}
