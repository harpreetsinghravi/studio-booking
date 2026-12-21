package com.example.studiobooking.common.error;

import java.net.URI;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Base URI for problem {@code type} values, e.g. https://helpdesk.example.com/problems/. */
@ConfigurationProperties("app.problems")
public record ProblemProperties(
        @DefaultValue("https://example.com/problems/") URI baseUri) {

    public URI type(String slug) {
        return baseUri.resolve(slug);
    }
}
