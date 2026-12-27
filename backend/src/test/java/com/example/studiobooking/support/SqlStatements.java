package com.example.studiobooking.support;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;

/**
 * How many SQL statements something costs. The counter belongs to the whole test context: a test that switched it off
 * once made every later count 0, and "at most 4" and "the same for 1 as for 9" passed on nothing. So it is never
 * switched here, and a count of 0 fails.
 */
public final class SqlStatements {

    private SqlStatements() {}

    public static long count(EntityManagerFactory entityManagers, Runnable work) {
        var statistics = entityManagers.unwrap(SessionFactory.class).getStatistics();
        assertThat(statistics.isStatisticsEnabled())
                .as("the statement counter is on (application-test.yaml)")
                .isTrue();
        statistics.clear();
        work.run();
        var count = statistics.getPrepareStatementCount();
        assertThat(count).as("statements counted").isPositive();
        return count;
    }
}
