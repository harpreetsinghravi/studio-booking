package com.example.studiobooking.support;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.junit.jupiter.api.Tag;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureRestTestClient;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

/** Full application on a random port + real PostgreSQL, called over HTTP with real cookies. Name tests *IT. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@Import({
    TestcontainersConfiguration.class,
    MutableClockConfiguration.class,
    TestAccounts.class,
    TestClasses.class,
    Outbox.class
})
@ActiveProfiles("test")
@Tag("integration")
public @interface HttpIntegrationTest {}
