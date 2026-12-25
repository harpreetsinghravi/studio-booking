package com.example.studiobooking.web;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.HttpIntegrationTest;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.testcontainers.Testcontainers;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;
import org.yaml.snakeyaml.Yaml;

/**
 * Behind the TLS edge every visitor keeps their own address and sign-in limit, at nginx and in the API, and no client
 * can choose its address. The real Caddy with {@code edge/Caddyfile}, the real nginx configuration of
 * {@code frontend/nginx}, and the trust that {@code docker-compose.prod.yml} adds, with the edge's address put in its
 * place.
 */
@HttpIntegrationTest
class NginxRealIpIT {

    /** The default of {@code app.login.ip-limit}: the test runs in the context other tests use, not one of its own. */
    private static final int IP_LIMIT = 30;

    private static final Path APP = Path.of("..");
    private static final String TRUSTED = "${EDGE_PROXY_IP:-172.30.80.10}";
    private static final String NGINX = "nginx:stable-alpine";
    private static final String LOGIN = "/api/v1/auth/login";
    private static final String FORGED = "203.0.113.";

    @LocalServerPort
    int port;

    @Test
    @DisplayName("NFR-12 nginx's sign-in limit is per visitor behind the edge; a forged X-Forwarded-For is ignored")
    void should_limitEachVisitorOnTheirOwnAtNginx() throws IOException, InterruptedException {
        try (var network = Network.newNetwork();
                var api = nginx(network, "api")
                        .withCopyToContainer(Transferable.of("""
                                        server {
                                            listen 8080;
                                            location / { return 200 "$http_x_forwarded_for"; }
                                        }
                                        """), "/etc/nginx/conf.d/default.conf")
                        .withExposedPorts(8080);
                var edge = edge(network);
                // Burst 1 at 1 a minute: two requests pass, the third is refused.
                var web = web(network, "api:8080", "1r/m", "1");
                var first = visitor(network);
                var second = visitor(network);
                var direct = visitor(network)) {
            api.start();
            start(network, edge, web);
            first.start();
            second.start();
            direct.start();
            var throughEdge = "http://edge" + LOGIN + "?q=zyxquery";

            assertThat(post(first, throughEdge, FORGED + 1)).isEqualTo(address(first, network) + " 200");
            assertThat(post(first, throughEdge, FORGED + 2)).isEqualTo(address(first, network) + " 200");
            assertThat(post(first, throughEdge, FORGED + 3)).endsWith(" 429");
            assertThat(post(second, throughEdge, FORGED + 4)).isEqualTo(address(second, network) + " 200");

            // Past the edge, straight to nginx: the header is not believed, and changing it buys nothing.
            var straight = "http://web:8080" + LOGIN;
            assertThat(post(direct, straight, FORGED + 5)).isEqualTo(address(direct, network) + " 200");
            assertThat(post(direct, straight, FORGED + 6)).isEqualTo(address(direct, network) + " 200");
            assertThat(post(direct, straight, FORGED + 7)).endsWith(" 429");

            // NFR-16: the logs have the visitor's address and the path, and no query string, the referrer's included.
            assertThat(web.getLogs())
                    .contains(address(first, network) + " - [", "\"POST " + LOGIN + " HTTP/", "\"http://site/sign-in\"")
                    .doesNotContain("zyx", FORGED);
        }
    }

    @Test
    @DisplayName("NFR-12 / OI-2 the API's own per-IP limit sees the visitor's address behind the edge")
    void should_limitEachVisitorOnTheirOwnInTheApi() throws IOException, InterruptedException {
        Testcontainers.exposeHostPorts(port);
        try (var network = Network.newNetwork();
                var edge = edge(network);
                // nginx's own limit is out of the way: a 429 here is the API's.
                var web = web(network, "host.testcontainers.internal:" + port, "100r/s", "100");
                var first = visitor(network);
                var second = visitor(network)) {
            start(network, edge, web);
            first.start();
            second.start();
            var token = csrfToken(first);

            // An address of its own each time, so the per-email lock (5) is not what answers.
            for (int i = 0; i < IP_LIMIT; i++) {
                assertThat(signIn(first, token, FORGED + i)).endsWith(" 401");
            }
            assertThat(signIn(first, token, FORGED + 99))
                    .contains("/rate-limited")
                    .endsWith(" 429");

            assertThat(signIn(second, csrfToken(second), FORGED + 9)).endsWith(" 401");
        }
    }

    private static Map<String, Object> compose() throws IOException {
        return new Yaml().load(Files.readString(APP.resolve("docker-compose.prod.yml")));
    }

    private static GenericContainer<?> edge(Network network) throws IOException {
        var service = map(compose(), "services", "edge");
        // The address that is trusted is the one the edge is given.
        assertThat(map(service, "networks", "edge")).containsEntry("ipv4_address", TRUSTED);
        return new GenericContainer<>((String) Objects.requireNonNull(service.get("image")))
                .withNetwork(network)
                .withNetworkAliases("edge")
                .withEnv("SITE_DOMAIN", ":80")
                .withEnv("ACME_EMAIL", "ops@example.com")
                .withCopyToContainer(
                        Transferable.of(Files.readAllBytes(APP.resolve("edge/Caddyfile"))), "/etc/caddy/Caddyfile")
                .withExposedPorts(80)
                .withStartupTimeout(Duration.ofSeconds(90));
    }

    /** The web image's nginx configuration. */
    private static GenericContainer<?> web(Network network, String apiUpstream, String loginRate, String burst)
            throws IOException {
        var web = nginx(network, "web")
                .withEnv("API_UPSTREAM", apiUpstream)
                .withEnv("LOGIN_RATE_LIMIT", loginRate)
                .withEnv("LOGIN_RATE_BURST", burst)
                .withEnv("APP_SEARCH_INDEXING", "false")
                .withExposedPorts(8080)
                .waitingFor(Wait.forListeningPort());
        for (var file : List.of("templates/default.conf.template", "proxy.inc", "security-headers.inc")) {
            var target = file.startsWith("templates/") ? "/etc/nginx/" : "/etc/nginx/conf.d/";
            web.withCopyToContainer(
                    Transferable.of(
                            Files.readAllBytes(APP.resolve("frontend/nginx").resolve(file))),
                    target + file);
        }
        return web;
    }

    /** Starts the edge, then nginx trusting the address the edge got. */
    private static void start(Network network, GenericContainer<?> edge, GenericContainer<?> web) throws IOException {
        var compose = compose();
        assertThat(String.valueOf(map(compose, "services", "web").get("configs")))
                .contains("source=real-ip", "target=/etc/nginx/conf.d/real-ip.conf");
        var trust = (String)
                Objects.requireNonNull(map(compose, "configs", "real-ip").get("content"));
        assertThat(trust).contains("set_real_ip_from " + TRUSTED + ";");
        edge.start();
        web.withCopyToContainer(
                Transferable.of(trust.replace(TRUSTED, address(edge, network))), "/etc/nginx/conf.d/real-ip.conf");
        web.start();
    }

    private static GenericContainer<?> nginx(Network network, String alias) {
        return new GenericContainer<>(NGINX)
                .withNetwork(network)
                .withNetworkAliases(alias)
                .withStartupTimeout(Duration.ofSeconds(60));
    }

    private static GenericContainer<?> visitor(Network network) {
        return new GenericContainer<>(NGINX)
                .withNetwork(network)
                .withCommand("sleep", "600")
                .waitingFor(Wait.forSuccessfulCommand("true"));
    }

    /** On the test's network: with a host port exposed, a container is on Docker's default network as well. */
    private static String address(GenericContainer<?> container, Network network) {
        return container.getCurrentContainerInfo().getNetworkSettings().getNetworks().values().stream()
                .filter(joined -> network.getId().equals(joined.getNetworkID()))
                .map(joined -> Objects.requireNonNull(joined.getIpAddress()))
                .findFirst()
                .orElseThrow();
    }

    /** The answer's body and status. */
    private static String post(GenericContainer<?> from, String url, String forged, String... more)
            throws IOException, InterruptedException {
        var command = new ArrayList<>(List.of(
                "curl",
                "-sS",
                "-X",
                "POST",
                "-w",
                " %{http_code}",
                "-H",
                "X-Forwarded-For: " + forged,
                "-H",
                "Referer: http://site/sign-in?q=zyxpage"));
        command.addAll(List.of(more));
        command.add(url);
        return exec(from, command.toArray(String[]::new));
    }

    private static String csrfToken(GenericContainer<?> from) throws IOException, InterruptedException {
        var headers = exec(from, "curl", "-sS", "-D", "-", "-o", "/dev/null", "http://edge/api/v1/auth/csrf");
        var cookie = Pattern.compile("XSRF-TOKEN=([^;\\s]+)").matcher(headers);
        assertThat(cookie.find()).as(headers).isTrue();
        return cookie.group(1);
    }

    private static String signIn(GenericContainer<?> from, String token, String forged)
            throws IOException, InterruptedException {
        return post(
                from,
                "http://edge" + LOGIN,
                forged,
                "-H",
                "Content-Type: application/json",
                "-H",
                "Cookie: XSRF-TOKEN=" + token,
                "-H",
                "X-XSRF-TOKEN: " + token,
                "-d",
                "{\"email\":\"" + UUID.randomUUID() + "@example.com\",\"password\":\"not the password\"}");
    }

    private static String exec(GenericContainer<?> in, String... command) throws IOException, InterruptedException {
        var result = in.execInContainer(command);
        assertThat(result.getExitCode()).as(result.getStderr()).isZero();
        return result.getStdout();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Map<String, Object> from, String... path) {
        var current = from;
        for (var key : path) {
            current = (Map<String, Object>) Objects.requireNonNull(current.get(key), key);
        }
        return current;
    }
}
