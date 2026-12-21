package com.example.studiobooking.users;

import com.example.studiobooking.common.error.RequestValidationException;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * NIST SP 800-63B / OWASP: length 12–128 (Bean Validation), no composition rules, reject passwords found in
 * breach corpora. The list ships in resources (security/common-passwords.txt; source noted in the file).
 */
@Component
class PasswordPolicy {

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

    void check(String field, String password) {
        if (common.contains(password.toLowerCase(Locale.ROOT))) {
            throw new RequestValidationException(
                    field, "CommonPassword", "This password is too common. Choose a longer or less predictable one");
        }
    }
}
