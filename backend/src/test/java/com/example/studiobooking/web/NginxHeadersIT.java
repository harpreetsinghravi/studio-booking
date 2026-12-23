package com.example.studiobooking.web;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;

/**
 * NFR-29 for what nginx itself answers: a real nginx with this app's own templates and includes, configured the way
 * the web image configures it.
 */
@Tag("integration")
class NginxHeadersIT {

    private static final Path NGINX = Path.of("..", "frontend", "nginx");

    private static GenericContainer<?> nginx(String searchIndexing) throws IOException {
        var container = new GenericContainer<>("nginx:stable-alpine")
                .withEnv("API_UPSTREAM", "127.0.0.1:9")
                .withEnv("LOGIN_RATE_LIMIT", "10r/m")
                .withEnv("LOGIN_RATE_BURST", "5")
                .withEnv("APP_SEARCH_INDEXING", searchIndexing)
                .withExposedPorts(8080)
                .waitingFor(Wait.forHttp("/healthz"))
                .withStartupTimeout(Duration.ofSeconds(60));
        try (var files = Files.walk(NGINX)) {
            for (var file : files.filter(Files::isRegularFile).toList()) {
                var name = file.getFileName().toString();
                var target = (name.endsWith(".inc") ? "/etc/nginx/conf.d/" : "/etc/nginx/templates/") + name;
                container.withCopyToContainer(Transferable.of(Files.readAllBytes(file)), target);
            }
        }
        return container;
    }

    @ParameterizedTest(name = "APP_SEARCH_INDEXING={0} -> [{1}]")
    @CsvSource({"false, noindex", "true, ''"})
    @DisplayName("AC-09.7 pages, static files and unknown routes say noindex until APP_SEARCH_INDEXING is true")
    void should_followTheSetting(String setting, String expected) throws Exception {
        try (var container = nginx(setting);
                var http = HttpClient.newHttpClient()) {
            container.start();
            var base = "http://" + container.getHost() + ":" + container.getMappedPort(8080);

            var paths = new String[] {
                "/",
                "/classes/0192f0a0-0000-7000-8000-000000000001",
                "/privacy",
                "/favicon.ico",
                "/some/spa/route",
                "/missing-12345678.js",
                "/healthz",
                "/actuator/x"
            };
            for (var path : paths) {
                var response = http.send(
                        HttpRequest.newBuilder(URI.create(base + path)).build(),
                        HttpResponse.BodyHandlers.discarding());
                assertThat(response.headers().allValues("X-Robots-Tag"))
                        .as(path)
                        .isEqualTo(expected.isEmpty() ? List.of() : List.of(expected));
            }
        }
    }

    /** A crawler that may not fetch a page never sees its noindex, so robots.txt must not block anything. */
    @Test
    @DisplayName("AC-09.7 robots.txt, if present, disallows none of the app's addresses")
    void should_notBlockCrawlers() throws IOException {
        var robots = Path.of("..", "frontend", "public", "robots.txt");

        if (Files.exists(robots)) {
            assertThat(Files.readAllLines(robots))
                    .noneMatch(line -> line.strip().matches("(?i)disallow\\s*:\\s*\\S.*"));
        }
    }
}
