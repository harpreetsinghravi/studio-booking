package com.example.studiobooking.config;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;

/** Lets web-slice tests in other packages import the package-private security configuration. */
@TestConfiguration(proxyBeanMethods = false)
@Import(SecurityConfig.class)
public class TestSecurityImports {}
