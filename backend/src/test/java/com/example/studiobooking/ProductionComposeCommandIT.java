package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The runbook's {@code dc} line against what a deployment leaves behind: {@code scripts/deploy.sh} is run as it is,
 * with a {@code docker} and a {@code curl} that only say yes, and the real {@code docker compose} then reads the
 * runbook's files. No container is started.
 */
@Tag("integration")
class ProductionComposeCommandIT {

    private static final String API = "ghcr.io/studio/api@sha256:" + "a".repeat(64);
    private static final String WEB = "ghcr.io/studio/web@sha256:" + "b".repeat(64);

    @TempDir
    Path host;

    private record Result(int exit, String output) {}

    private Result run(Map<String, String> environment, List<String> command) throws IOException, InterruptedException {
        var builder = new ProcessBuilder(command).directory(host.toFile()).redirectErrorStream(true);
        List.of("API_IMAGE", "WEB_IMAGE", "DEPLOY_HOST", "DEPLOY_ENV", "DEPLOY_PROJECT", "DEPLOY_EDGE", "DB_URL")
                .forEach(builder.environment()::remove);
        builder.environment().putAll(environment);
        var process = builder.start();
        var output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        return new Result(process.waitFor(), output);
    }

    /** prod.env as an operator fills it: every variable the compose file insists on, but the images. */
    private void writeProductionSettings(String compose) throws IOException {
        var settings = new StringBuilder();
        Pattern.compile("\\$\\{([A-Z_]+):\\?")
                .matcher(compose)
                .results()
                .map(found -> found.group(1))
                .distinct()
                .filter(name -> !name.endsWith("_IMAGE"))
                .forEach(name -> settings.append(name).append("=x\n"));
        Files.createDirectories(host.resolve(".deploy"));
        Files.writeString(host.resolve(".deploy/prod.env"), settings);
    }

    private void deploy() throws IOException, InterruptedException {
        Files.createDirectories(host.resolve("scripts"));
        Files.copy(Path.of("../scripts/deploy.sh"), host.resolve("scripts/deploy.sh"));
        var stubs = Files.createDirectories(host.resolve("stubs"));
        for (var name : new String[] {"docker", "curl"}) {
            var stub = Files.writeString(stubs.resolve(name), "#!/bin/sh\nexit 0\n");
            Files.setPosixFilePermissions(stub, PosixFilePermissions.fromString("rwx------"));
        }
        var result = run(
                Map.of("PATH", stubs + ":" + System.getenv("PATH")), List.of("bash", "scripts/deploy.sh", API, WEB));
        assertThat(result.exit()).as(result.output()).isZero();
    }

    @Test
    @DisplayName("The runbook's dc reads the deployed images from what deploy.sh leaves, with nothing in the shell")
    void should_resolveTheRunbooksCommandAfterADeployment() throws Exception {
        var compose = Files.readString(Path.of("../docker-compose.prod.yml"));
        Files.writeString(host.resolve("docker-compose.prod.yml"), compose);
        writeProductionSettings(compose);
        deploy();
        var line = Pattern.compile("`dc` stands for `(docker compose [^`]+)`")
                .matcher(Files.readString(Path.of("../docs/ops/runbook.md")));
        assertThat(line.find()).isTrue();
        var command = new ArrayList<>(List.of(line.group(1).split(" ")));
        command.addAll(List.of("config", "--images"));

        var result = run(Map.of(), command);

        assertThat(result.exit()).as(result.output()).isZero();
        assertThat(result.output().lines()).contains(API, WEB);
    }
}
