package com.example.studiobooking.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param dir where {@code closures.jsonl} is kept: a volume of its own, never part of the database backup
 * @param replay after a restore: apply the logged closures again before the API serves anything
 */
@ConfigurationProperties("app.closure-log")
record ClosureLogProperties(
        @DefaultValue("/var/lib/studio-booking/closure-log") String dir,
        @DefaultValue("false") boolean replay) {}
