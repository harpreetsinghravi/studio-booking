package com.example.studiobooking.common.persistence;

import com.example.studiobooking.common.security.CurrentActor;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.auditing.DateTimeProvider;
import org.springframework.data.domain.AuditorAware;
import org.springframework.data.jpa.repository.config.EnableJpaAuditing;

/**
 * Fills created/updated timestamps from the injected Clock and created/updated-by from the signed-in account. Work
 * with no signed-in account (start-up, jobs, link holders) is recorded as the system actor, the nil UUID (NFR-14).
 */
@Configuration(proxyBeanMethods = false)
@EnableJpaAuditing(auditorAwareRef = "auditorAware", dateTimeProviderRef = "auditingDateTimeProvider")
class AuditingConfig {

    @Bean
    AuditorAware<UUID> auditorAware() {
        return () -> Optional.of(CurrentActor.id());
    }

    @Bean
    DateTimeProvider auditingDateTimeProvider(Clock clock) {
        return () -> Optional.of(clock.instant());
    }
}
