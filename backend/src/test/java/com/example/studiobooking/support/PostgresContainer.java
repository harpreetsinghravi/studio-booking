package com.example.studiobooking.support;

import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** One PostgreSQL per test JVM, shared by every cached Spring context. Same major/minor as production. */
public interface PostgresContainer {

    @Container
    @ServiceConnection
    PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18.7-alpine");
}
