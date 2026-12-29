package com.example.studiobooking.privacy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.studiobooking.Application;
import com.example.studiobooking.support.PostgresContainer;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ConfigurableApplicationContext;

/**
 * The application started as an operator starts it after a restore, with {@code app.closure-log.replay=true} (ADR-006).
 * Not a {@code @SpringBootTest}: a start that must fail can't be one.
 */
@Tag("integration")
@ExtendWith(OutputCaptureExtension.class)
class ClosureReplayStartIT {

    @TempDir
    Path volume;

    private ConfigurableApplicationContext start() {
        var database = PostgresContainer.postgres;
        database.start(); // no-op when another test has started it; it belongs to no context of this class
        return new SpringApplicationBuilder(Application.class)
                .profiles("test")
                .run(
                        "--spring.datasource.url=" + database.getJdbcUrl(),
                        "--spring.datasource.username=" + database.getUsername(),
                        "--spring.datasource.password=" + database.getPassword(),
                        "--server.port=0",
                        "--app.closure-log.dir=" + volume,
                        "--app.closure-log.replay=true");
    }

    @Test
    @DisplayName("NFR-17 flag set on a new or lost volume (the directory, no file): the API doesn't start or serve")
    void should_notStartWithoutTheFile(CapturedOutput output) {
        assertThatThrownBy(this::start).hasStackTraceContaining("there is no closure log");

        assertThat(output).doesNotContain("Tomcat started on port");
        assertThat(volume).isEmptyDirectory();
    }

    @Test
    @DisplayName("NFR-17 flag set and a damaged line: the API doesn't start or serve")
    void should_notStartWithADamagedLine(CapturedOutput output) throws IOException {
        Files.writeString(volume.resolve(ClosureLog.FILE), "rubbish\n");

        assertThatThrownBy(this::start).hasStackTraceContaining("could not be read");

        assertThat(output).doesNotContain("Tomcat started on port");
    }

    @Test
    @DisplayName("Flag set and a readable log: the replay runs before the web server, and the API starts")
    void should_replayAndThenServe(CapturedOutput output) throws IOException {
        Files.writeString(
                volume.resolve(ClosureLog.FILE),
                "{\"accountId\":\"" + UUID.randomUUID() + "\",\"closedAt\":\"2027-01-04T15:00:00Z\"}\n");

        try (var context = start()) {
            assertThat(context.isRunning()).isTrue();
        }

        assertThat(output.getAll().indexOf("closure-replay done logged=1 closed=0 unreadable=0"))
                .isNotNegative()
                .isLessThan(output.getAll().indexOf("Tomcat started on port"));
    }
}
