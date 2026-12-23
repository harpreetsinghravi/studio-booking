package com.example.studiobooking.common.persistence;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.jdbc.support.SQLExceptionSubclassTranslator;
import org.springframework.jdbc.support.SQLExceptionTranslator;

/**
 * Spring's JDBC translation doesn't know PostgreSQL's {@code 55P03} (lock_timeout), which Hibernate does: without
 * this, a class lock that timed out in plain SQL would be an unknown error (500) and never be retried. Boot gives
 * this bean to {@code JdbcTemplate} and so to {@code JdbcClient}.
 */
@Configuration(proxyBeanMethods = false)
class LockTimeoutTranslation {

    private static final String LOCK_NOT_AVAILABLE = "55P03";

    @Bean
    SQLExceptionTranslator sqlExceptionTranslator() {
        var translator = new SQLExceptionSubclassTranslator();
        translator.setCustomTranslator((task, sql, failure) -> LOCK_NOT_AVAILABLE.equals(failure.getSQLState())
                ? new CannotAcquireLockException(task + "; " + failure.getMessage(), failure)
                : null);
        return translator;
    }
}
