package com.example.studiobooking.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * The most one daily run does in each step that can't be taken back or that writes to people, so that a wrong clock or
 * a database that isn't the one expected can't empty the studio overnight (docs/ops/runbook.md). Above the limit,
 * warnings and closures do that many and the rest the next day; the other two steps do nothing until an operator has
 * looked and raised the number. The API doesn't start with a limit that would stop a step for good.
 *
 * @param maxClasses classes whose customers' links are removed
 * @param maxClosures accounts closed for inactivity, at least {@value #DAYS_OF_WARNINGS} times {@code maxWarnings}
 * @param maxWarnings inactivity warnings sent
 * @param maxUnconfirmed unfinished sign-ups deleted
 */
@ConfigurationProperties("app.retention")
record RetentionProperties(
        @DefaultValue("200") int maxClasses,
        @DefaultValue("200") int maxClosures,
        @DefaultValue("50") int maxWarnings,
        @DefaultValue("500") int maxUnconfirmed) {

    /** The dates of this many days of warnings can all be closed at one run: today's and three missed ones. */
    static final int DAYS_OF_WARNINGS = 4;

    RetentionProperties {
        if (maxClasses < 1 || maxClosures < 1 || maxWarnings < 1 || maxUnconfirmed < 1) {
            throw new IllegalArgumentException("Every APP_RETENTION_MAX_* limit must be 1 or more");
        }
        if (maxClosures < (long) DAYS_OF_WARNINGS * maxWarnings) {
            throw new IllegalArgumentException("APP_RETENTION_MAX_CLOSURES (" + maxClosures + ") must be at least "
                    + DAYS_OF_WARNINGS + " times APP_RETENTION_MAX_WARNINGS (" + maxWarnings
                    + "): those warned fall due 30 days later and must be closable then, also after missed days");
        }
    }
}
