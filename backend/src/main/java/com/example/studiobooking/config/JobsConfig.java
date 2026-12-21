package com.example.studiobooking.config;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Switches the in-process jobs on (ADR-002): the email sender and the limiter's eviction. Off with
 * {@code app.jobs.enabled=false} (tests call the job methods directly with a fixed Clock).
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "app.jobs.enabled", havingValue = "true", matchIfMissing = true)
class JobsConfig {}
