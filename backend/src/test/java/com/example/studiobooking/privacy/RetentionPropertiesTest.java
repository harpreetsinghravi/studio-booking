package com.example.studiobooking.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

/** A configuration that would stop a step of the daily run for good doesn't start. */
class RetentionPropertiesTest {

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(RetentionProperties.class)
    static class Config {}

    private final ApplicationContextRunner runner = new ApplicationContextRunner().withUserConfiguration(Config.class);

    @Test
    @DisplayName("The defaults start, with room to close four days of warnings in one run")
    void should_startWithTheDefaults() {
        runner.run(context -> {
            var limits = context.getBean(RetentionProperties.class);
            assertThat(limits.maxClosures()).isGreaterThanOrEqualTo(4 * limits.maxWarnings());
        });
    }

    @Test
    @DisplayName("Fewer closures than four times the warnings: no start, and the message names both variables")
    void should_refuseClosuresBelowTheWarnings() {
        runner.withPropertyValues("app.retention.max-warnings=100", "app.retention.max-closures=399")
                .run(context -> assertThat(context.getStartupFailure())
                        .rootCause()
                        .hasMessageContaining("APP_RETENTION_MAX_CLOSURES (399)")
                        .hasMessageContaining("APP_RETENTION_MAX_WARNINGS (100)"));
        runner.withPropertyValues("app.retention.max-warnings=100", "app.retention.max-closures=400")
                .run(context -> assertThat(context).hasNotFailed());
    }

    @ParameterizedTest
    @CsvSource({"max-classes", "max-closures", "max-warnings", "max-unconfirmed"})
    @DisplayName("A limit of 0 would stop its step for good: no start")
    void should_refuseZero(String limit) {
        runner.withPropertyValues("app.retention." + limit + "=0")
                .run(context ->
                        assertThat(context.getStartupFailure()).rootCause().hasMessageContaining("must be 1 or more"));
    }
}
