package com.example.studiobooking.studio;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Operator configuration (environment variables APP_STUDIO_*). The defaults are the fictional pilot identity
 * (ASSUMPTION-16, NFR-27: reserved example.com, 555-01xx). {@code address} lines are separated by {@code ;}.
 */
@ConfigurationProperties("app.studio")
record StudioProperties(
        @DefaultValue("Fig Street Pottery") String name,
        @DefaultValue("41 Fig Street;Brooklyn, NY 11201") String address,
        @DefaultValue("(212) 555-0147") String phone,
        @DefaultValue("hello@example.com") String email,
        @DefaultValue("America/New_York") String timeZone) {}
