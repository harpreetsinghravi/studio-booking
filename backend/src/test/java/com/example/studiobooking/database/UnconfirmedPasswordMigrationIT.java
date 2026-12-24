package com.example.studiobooking.database;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.support.PostgresContainer;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The CR-2 migration on a database that already holds accounts (X-db-destructive: unconfirmed passwords only). */
@Tag("integration")
class UnconfirmedPasswordMigrationIT {

    /** The last version before the change. */
    private static final String BEFORE = "202612221000";

    @Test
    @DisplayName("FR-09 CR-2 the migration erases the passwords of unconfirmed accounts and no others")
    void should_eraseOnlyUnconfirmedPasswords() throws SQLException {
        var postgres = PostgresContainer.postgres;
        postgres.start();
        var user = postgres.getUsername();
        var password = postgres.getPassword();
        try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), user, password);
                var statement = connection.createStatement()) {
            statement.execute("drop database if exists cr2_migration");
            statement.execute("create database cr2_migration");
        }
        var url = "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/cr2_migration";
        // Without the repeatable scripts: they describe the newest schema, and their tables don't exist yet at BEFORE.
        Flyway.configure()
                .dataSource(url, user, password)
                .target(BEFORE)
                .repeatableSqlMigrationPrefix("NONE")
                .load()
                .migrate();
        try (var connection = DriverManager.getConnection(url, user, password);
                var statement = connection.createStatement()) {
            statement.execute("""
                    insert into accounts (id, role, status, name, email, password_hash, adult_confirmed_at,
                                          email_confirmed_at)
                    values (gen_random_uuid(), 'CUSTOMER', 'UNCONFIRMED', 'Eve', 'eve@example.com', '{noop}a', now(), null),
                           (gen_random_uuid(), 'CUSTOMER', 'ACTIVE', 'Ana', 'ana@example.com', '{noop}b', now(), now()),
                           (gen_random_uuid(), 'TEACHER', 'ACTIVE', 'Mira', 'mira@example.com', '{noop}c', null, null),
                           (gen_random_uuid(), 'TEACHER', 'INVITED', 'Jo', 'jo@example.com', null, null, null)""");
        }

        Flyway.configure().dataSource(url, user, password).load().migrate();

        var rows = new ArrayList<String>();
        try (var connection = DriverManager.getConnection(url, user, password);
                var statement = connection.createStatement();
                var result =
                        statement.executeQuery("select email, status, password_hash from accounts order by email")) {
            while (result.next()) {
                rows.add(result.getString(1) + " " + result.getString(2) + " " + result.getString(3));
            }
        }
        assertThat(rows)
                .containsExactly(
                        "ana@example.com ACTIVE {noop}b",
                        "eve@example.com UNCONFIRMED null",
                        "jo@example.com INVITED null",
                        "mira@example.com ACTIVE {noop}c");
    }
}
