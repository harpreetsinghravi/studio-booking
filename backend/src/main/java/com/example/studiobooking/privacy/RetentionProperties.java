package com.example.studiobooking.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * The most one daily run may do in each step that can't be taken back or that writes to people. Above it the step does
 * nothing at all and the run is recorded as failed, so that a wrong clock or a database that isn't the one expected
 * can't empty the studio overnight. An operator raises the number after looking (docs/ops/runbook.md).
 *
 * @param maxClasses classes whose customers' links are removed
 * @param maxClosures accounts closed for inactivity
 * @param maxWarnings inactivity warnings sent
 * @param maxUnconfirmed unfinished sign-ups deleted
 */
@ConfigurationProperties("app.retention")
record RetentionProperties(
        @DefaultValue("200") int maxClasses,
        @DefaultValue("25") int maxClosures,
        @DefaultValue("100") int maxWarnings,
        @DefaultValue("500") int maxUnconfirmed) {}
