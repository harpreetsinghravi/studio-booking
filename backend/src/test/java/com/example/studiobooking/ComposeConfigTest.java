package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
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

    @Test
    @DisplayName("NFR-12 the edge is published on IPv4 only, and no other container can get its fixed address")
    void should_publishTheEdgeOnIpv4AndKeepItsAddressFree() throws Exception {
        var prod = read("docker-compose.prod.yml");

        assertThat(prod)
                .contains("\"0.0.0.0:80:80\"", "\"0.0.0.0:443:443\"", "\"0.0.0.0:443:443/udp\"")
                .doesNotContain("- \"80:80\"", "- \"443:443", "enable_ipv6");
        // Docker hands out the upper half; the edge's address is in the lower one.
        assertThat(prod)
                .contains("subnet: ${EDGE_SUBNET:-172.30.80.0/24}")
                .contains("ip_range: ${EDGE_IP_RANGE:-172.30.80.128/25}")
                .contains("ipv4_address: ${EDGE_PROXY_IP:-172.30.80.10}");
        assertThat(read("edge/Caddyfile")).doesNotContain("AAAA");
        assertThat(read("README.md")).contains("no AAAA record");
    }

    @Test
    @DisplayName("PD-35 the settings the API reads reach the stacks that run it")
    void should_passTheLimitsAndTheProblemBaseUriOn() throws Exception {
        assertThat(read("docker-compose.prod.yml"))
                .contains("APP_LOGIN_IP_LIMIT: ${APP_LOGIN_IP_LIMIT:-30}")
                .contains("APP_CONFIRMATION_EMAIL_LIMIT: ${APP_CONFIRMATION_EMAIL_LIMIT:-5}");
        assertThat(read("docker-compose.yml")).contains("APP_PROBLEMS_BASE_URI: ${APP_PROBLEMS_BASE_URI:-");
        assertThat(read(".env.example")).contains("APP_PROBLEMS_BASE_URI=");
    }

    /** Fixed by the image and the volume beside it: a compose file that changed it would lose the log. */
    private static final Set<String> NOT_PASSED_ON = Set.of("APP_CLOSURE_LOG_DIR");

    private static Set<String> variables(String text, String pattern) {
        return Pattern.compile(pattern)
                .matcher(text)
                .results()
                .map(found -> found.group(1))
                .collect(Collectors.toCollection(TreeSet::new));
    }

    @Test
    @DisplayName("Every APP_* setting the API reads, the stop switch included, reaches it in both compose files")
    void should_passEverySettingToTheApi() throws Exception {
        var read = variables(read("backend/src/main/resources/application.yaml"), "\\$\\{(APP_[A-Z0-9_]+)");
        var named = variables(read("docs/ops/runbook.md") + read(".env.example"), "\\b(APP_[A-Z0-9_]*[A-Z0-9])\\b");

        assertThat(read).contains("APP_JOBS_ENABLED", "APP_REPLAY_CLOSURES", "APP_RETENTION_MAX_CLOSURES");
        assertThat(read).as("named to the operator but read by nothing").containsAll(named);
        read.removeAll(NOT_PASSED_ON);
        for (var file : new String[] {"docker-compose.yml", "docker-compose.prod.yml"}) {
            var compose = read(file);
            var api = compose.substring(compose.indexOf("\n  api:\n"));
            api = api.substring(0, api.indexOf("volumes:"));
            assertThat(variables(api, "(?m)^      (APP_[A-Z0-9_]+): \\$\\{\\1[:}]"))
                    .as(file)
                    .containsAll(read);
        }
    }
}
