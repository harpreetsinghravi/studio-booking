package com.example.studiobooking.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.client.RestTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A browser-like caller over real HTTP: keeps the SESSION and XSRF-TOKEN cookies, copies the token into
 * X-XSRF-TOKEN like the SPA does, and exposes status, headers and the JSON body of each answer.
 */
public final class ApiSession {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    public record Answer(int status, HttpHeaders headers, String body) {

        public JsonNode json() {
            return JSON.readTree(body);
        }
    }

    private final RestTestClient client;
    private final Map<String, String> cookies = new HashMap<>();
    private String forwardedFor;
    private String accountId;

    public ApiSession(RestTestClient client) {
        this.client = client;
    }

    /** Simulates a proxy-supplied X-Forwarded-For (ClientIpForgeryIT sends forged values this way). */
    public ApiSession forwardedFor(String value) {
        this.forwardedFor = value;
        return this;
    }

    /** A page loaded for somebody else than the session now holds (ADR-009). */
    public ApiSession namingAccount(Object id) {
        this.accountId = id.toString();
        return this;
    }

    public ApiSession fetchCsrf() {
        get("/api/v1/auth/csrf");
        assertThat(cookies).containsKey("XSRF-TOKEN");
        return this;
    }

    public Answer login(String email, String password) {
        if (!cookies.containsKey("XSRF-TOKEN")) {
            fetchCsrf();
        }
        var answer = post("/api/v1/auth/login", Map.of("email", email, "password", password));
        if (answer.status() == 200) {
            // Sign-in clears the CSRF cookie; the SPA asks for a new one right after (contract: getCsrfToken).
            fetchCsrf();
            accountId = answer.json().get("id").asString();
        }
        return answer;
    }

    public Answer get(String uri) {
        return send("GET", uri, null);
    }

    public Answer post(String uri, Object body) {
        return send("POST", uri, body);
    }

    /** Any method, for tests that walk the contract. */
    public Answer exchange(String method, String uri, Object body) {
        return send(method, uri, body);
    }

    public String cookie(String name) {
        return cookies.get(name);
    }

    /** With extra request headers, such as If-Match. */
    public Answer exchange(String method, String uri, Object body, Map<String, String> headers) {
        return send(method, uri, body, headers);
    }

    public void forgetSession() {
        cookies.remove("SESSION");
    }

    public void setCookie(String name, String value) {
        cookies.put(name, value);
    }

    private Answer send(String method, String uri, Object body) {
        return send(method, uri, body, Map.of());
    }

    private Answer send(String method, String uri, Object body, Map<String, String> headers) {
        var spec = client.method(HttpMethod.valueOf(method)).uri(uri);
        RestTestClient.RequestHeadersSpec<?> request = spec;
        if (body != null) {
            request = spec.contentType(MediaType.APPLICATION_JSON).body(body);
        }
        for (var cookie : cookies.entrySet()) {
            request = request.cookie(cookie.getKey(), cookie.getValue());
        }
        if (cookies.containsKey("XSRF-TOKEN") && !"GET".equals(method)) {
            request = request.header("X-XSRF-TOKEN", cookies.get("XSRF-TOKEN"));
        }
        if (forwardedFor != null) {
            request = request.header("X-Forwarded-For", forwardedFor);
        }
        // As the page does: a change to one's own data names the account it was loaded for (ADR-009).
        if (accountId != null && !"GET".equals(method) && uri.startsWith("/api/v1/me/")) {
            request = request.header("X-Account-Id", accountId);
        }
        for (var header : headers.entrySet()) {
            request = request.header(header.getKey(), header.getValue());
        }
        var result = request.exchange().returnResult();
        result.getResponseCookies().forEach((name, list) -> {
            var cookie = list.getFirst();
            if (cookie.getMaxAge().isZero() || cookie.getValue().isEmpty()) {
                cookies.remove(name);
            } else {
                cookies.put(name, cookie.getValue());
            }
        });
        var bytes = result.getResponseBodyContent();
        return new Answer(
                result.getStatus().value(),
                result.getResponseHeaders(),
                bytes == null ? "" : new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
    }
}
