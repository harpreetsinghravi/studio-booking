package com.example.studiobooking.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.context.ImportTestcontainers;

@TestConfiguration(proxyBeanMethods = false)
@ImportTestcontainers(PostgresContainer.class)
public class TestcontainersConfiguration {}
