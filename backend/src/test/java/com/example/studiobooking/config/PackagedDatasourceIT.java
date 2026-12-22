package com.example.studiobooking.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.PostgresContainer;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Objects;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * The datasource settings of the shipped {@code application.yaml}. No test profile and no service connection (which
 * would give Flyway its own connection whatever the file says): only the address and credentials are supplied, as the
 * environment does for the packaged application (ADR-001 §3).
 */
@SpringBootTest(properties = "app.jobs.enabled=false")
@DirtiesContext
@Tag("integration")
class PackagedDatasourceIT {

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        var postgres = PostgresContainer.postgres;
        postgres.start();
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired
    DataSource pool;

    @Autowired
    Flyway flyway;

    private static String show(Connection connection, String setting) throws SQLException {
        try (var statement = connection.createStatement();
                var result = statement.executeQuery("show " + setting)) {
            result.next();
            return result.getString(1);
        }
    }

    @Test
    @DisplayName("NFR-01 every pooled connection has the lock and statement limits, after rollbacks too")
    void should_limitPooledConnections() throws SQLException {
        var open = new ArrayList<Connection>();
        try {
            for (int i = 0; i < 4; i++) {
                var connection = pool.getConnection();
                open.add(connection);
                connection.rollback();
                assertThat(show(connection, "lock_timeout")).isEqualTo("3s");
                assertThat(show(connection, "statement_timeout")).isEqualTo("10s");
                connection.rollback();
            }
        } finally {
            for (var connection : open) {
                connection.close();
            }
        }
    }

    @Test
    @DisplayName("ADR-001 migrations run on a connection of their own, without the request limits")
    void should_notLimitMigrations() throws SQLException {
        var migrations = Objects.requireNonNull(flyway.getConfiguration().getDataSource());

        try (var connection = migrations.getConnection()) {
            assertThat(show(connection, "lock_timeout")).isEqualTo("0");
            assertThat(show(connection, "statement_timeout")).isEqualTo("0");
        }
    }
}
