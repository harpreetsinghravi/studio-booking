package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.MutableClock;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.Testcontainers;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;

/**
 * OI-2 / ADR-007 §3: a client can't pick its own address for the per-IP limit. A real nginx container with this
 * app's own {@code frontend/nginx/proxy.inc} sits in front of the API; each request carries a different forged
 * {@code X-Forwarded-For}. If the header were appended (the pack's default) every forged value would count as a new
 * client and the limit of 30 would never trip. With the override all of them are one address, and the 31st is refused.
 */
@HttpIntegrationTest
class ClientIpForgeryIT {

    private static final Path PROXY_INC = Path.of("..", "frontend", "nginx", "proxy.inc");

    private static GenericContainer<?> nginx;

    @LocalServerPort
    int port;

    @Autowired
    MutableClock clock;

    @Autowired
    RestTestClient client;

    @BeforeAll
    static void startNginx() {
        // Containers reach the API (running in this JVM) through Testcontainers' host bridge.
        // The port is only known once the context is up, so the config is written in @BeforeEach.
    }

    @AfterAll
    static void stopNginx() {
        if (nginx != null) {
            nginx.stop();
        }
    }

    @BeforeEach
    void setUp() throws Exception {
        clock.reset();
        if (nginx == null) {
            Testcontainers.exposeHostPorts(port);
            var conf = """
                    server {
                        listen 8080;
                        location /api/ {
                            proxy_pass http://host.testcontainers.internal:%d;
                            include /etc/nginx/conf.d/proxy.inc;
                        }
                    }
                    """.formatted(port);
            nginx = new GenericContainer<>("nginx:stable-alpine")
                    .withCopyToContainer(Transferable.of(Files.readAllBytes(PROXY_INC)), "/etc/nginx/conf.d/proxy.inc")
                    .withCopyToContainer(Transferable.of(conf), "/etc/nginx/templates/unused.txt")
                    .withCopyToContainer(Transferable.of(conf), "/etc/nginx/conf.d/default.conf")
                    .withExposedPorts(8080)
                    .waitingFor(Wait.forListeningPort())
                    .withStartupTimeout(Duration.ofSeconds(60));
            nginx.start();
        }
    }

    private ApiSession throughNginx(String forgedFor) {
        var proxied = RestTestClient.bindToServer()
                .baseUrl("http://" + nginx.getHost() + ":" + nginx.getMappedPort(8080))
                .build();
        return new ApiSession(proxied).forwardedFor(forgedFor);
    }

    @Test
    @DisplayName("NFR-12 / OI-2 thirty forged X-Forwarded-For values are still one client: the 31st attempt is 429")
    void should_keyTheLimitOnTheRealPeer() {
        var session = throughNginx("203.0.113.7").fetchCsrf();
        for (int i = 0; i < 30; i++) {
            session.forwardedFor("203.0.113." + (i + 1));
            assertThat(session.login("nobody" + i + "@example.com", "x").status())
                    .as("attempt %d", i + 1)
                    .isEqualTo(401);
        }

        session.forwardedFor("198.51.100.200");
        var refused = session.login("nobody-else@example.com", "x");

        assertThat(refused.status()).isEqualTo(429);
        assertThat(refused.json().get("type").asString()).endsWith("/rate-limited");
        assertThat(refused.headers().getFirst("Retry-After")).isNotNull();
    }

    @Test
    @DisplayName("OI-2 the proxy configuration overwrites X-Forwarded-For with the peer address instead of appending")
    void should_overwriteTheHeaderInTheProxyConfig() throws Exception {
        var inc = Files.readString(PROXY_INC);

        assertThat(inc).contains("proxy_set_header X-Forwarded-For $remote_addr;");
        assertThat(inc).doesNotContain("proxy_add_x_forwarded_for");
    }
}
