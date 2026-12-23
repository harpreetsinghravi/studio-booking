package com.example.studiobooking.accounts;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** {@code APP_PUBLIC_BASE_URL}: where emailed links point. Tokens go in the URL fragment (ADR-004 §3, ADR-005 §4). */
@ConfigurationProperties("app")
record LinkProperties(@DefaultValue("http://localhost:8080") String publicBaseUrl) {

    /** The page where the holder of a sign-up, reset or staff link chooses a password. */
    String setPasswordUrl(String token) {
        var base = publicBaseUrl.endsWith("/") ? publicBaseUrl.substring(0, publicBaseUrl.length() - 1) : publicBaseUrl;
        return base + "/set-password#token=" + token;
    }
}
