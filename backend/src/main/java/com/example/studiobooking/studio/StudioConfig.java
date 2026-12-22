package com.example.studiobooking.studio;

import java.time.ZoneId;
import java.util.Arrays;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(StudioProperties.class)
class StudioConfig {

    /** Fails start-up on an unknown zone instead of failing every later deadline calculation. */
    @Bean
    StudioInfo studioInfo(StudioProperties properties) {
        var zone = ZoneId.of(properties.timeZone());
        var lines = Arrays.stream(properties.address().split(";"))
                .map(String::strip)
                .filter(line -> !line.isEmpty())
                .toList();
        return new StudioInfo(properties.name(), lines, properties.phone(), properties.email(), zone.getId());
    }
}
