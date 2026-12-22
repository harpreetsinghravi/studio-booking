package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;

/**
 * Until bookings exist there is nothing to release or promote, so the port does nothing. An auto-configuration
 * because {@code @ConditionalOnMissingBean} is only reliable there: it is processed after every scanned bean, so
 * booking's implementation always wins.
 */
@AutoConfiguration
class ClassSeatHooksAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean
    ClassSeatHooks noClassSeatHooks() {
        return new ClassSeatHooks() {
            @Override
            public void beforeClassCancelled(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
                // no bookings or waitlist entries yet
            }

            @Override
            public void afterCapacityIncreased(ClassSeatSnapshot snapshot, Instant now, UUID actor) {
                // no waitlist yet
            }
        };
    }
}
