package com.example.studiobooking;

import com.example.studiobooking.support.TestcontainersConfiguration;
import org.springframework.boot.SpringApplication;

/** Run the app locally against a throwaway PostgreSQL container: ./mvnw spring-boot:test-run */
public class TestApplication {

    public static void main(String[] args) {
        SpringApplication.from(Application::main)
                .with(TestcontainersConfiguration.class)
                .withAdditionalProfiles("local")
                .run(args);
    }
}
