package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Configuration review as a test: the deployment files carry the settings that requirements depend on (L-32 Mailpit
 * retention, ADR-004 no admin password, pinned image tags). Plain text checks, no Docker needed.
 */
class ComposeConfigTest {

    private static String read(String file) throws Exception {
        return Files.readString(Path.of("..", file));
    }

    @Test
    @DisplayName("L-32 Mailpit keeps messages 30 days and 500 messages at most, with no persistent database")
    void should_limitMailpitRetention() throws Exception {
        var compose = read("docker-compose.yml");

        assertThat(compose).contains("MP_MAX_AGE: 30d");
        assertThat(compose).containsPattern("MP_MAX_MESSAGES: \\$\\{MAILPIT_MAX_MESSAGES:-500\\}");
        assertThat(compose).doesNotContain("MP_DATABASE");
    }

    @Test
    @DisplayName("A1 Mailpit is pinned to a release tag (and digest), never latest, and its UI is bound to localhost")
    void should_pinMailpitAndBindItsUiToLocalhost() throws Exception {
        var compose = read("docker-compose.yml");

        assertThat(compose).containsPattern("image: axllent/mailpit:v\\d+\\.\\d+\\.\\d+@sha256:[0-9a-f]{64}");
        assertThat(compose).doesNotContain("mailpit:latest");
        assertThat(compose).contains("127.0.0.1:${MAILPIT_PORT:-8025}:8025");
    }

    @Test
    @DisplayName("NFR-29 the web container gets APP_SEARCH_INDEXING too, and the image defaults it to false")
    void should_passSearchIndexingToTheWebContainer() throws Exception {
        for (var file : new String[] {"docker-compose.yml", "docker-compose.prod.yml"}) {
            var compose = read(file);
            var web = compose.substring(compose.indexOf("\n  web:\n"));
            assertThat(web.substring(0, web.indexOf("depends_on:")))
                    .as(file)
                    .contains("APP_SEARCH_INDEXING: ${APP_SEARCH_INDEXING:-false}");
        }
        assertThat(read("frontend/Dockerfile")).contains("APP_SEARCH_INDEXING=false");
    }

    @Test
    @DisplayName("ADR-004 no deployment file or example carries an initial admin password")
    void should_haveNoAdminPasswordVariable() throws Exception {
        for (var file : new String[] {"docker-compose.yml", "docker-compose.prod.yml", ".env.example", "README.md"}) {
            assertThat(read(file)).as(file).doesNotContain("APP_ADMIN_INITIAL_PASSWORD");
        }
    }

    @Test
    @DisplayName("FR-73 the API container is given the first admin's address, the mail host and the public URL")
    void should_passTheFirstAdminAndMailSettingsToTheApi() throws Exception {
        for (var file : new String[] {"docker-compose.yml", "docker-compose.prod.yml"}) {
            assertThat(read(file))
                    .as(file)
                    .contains("APP_ADMIN_EMAIL")
                    .contains("MAIL_HOST")
                    .contains("APP_PUBLIC_BASE_URL");
        }
    }
}
