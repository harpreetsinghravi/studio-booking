package com.example.studiobooking.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;

class ClosureLogTest {

    private static final Instant WHEN = Instant.parse("2027-01-15T23:00:00Z");

    @TempDir
    Path directory;

    private ClosureLog log() {
        return new ClosureLog(
                new ClosureLogProperties(directory.toString(), false),
                JsonMapper.builder().build());
    }

    @Test
    @DisplayName("No file yet: nothing to replay")
    void should_readNothingBeforeTheFirstClosure() {
        assertThat(log().read()).isEmpty();
    }

    @Test
    @DisplayName("A line cut short by a crash doesn't take the next one with it, and unreadable lines are passed over")
    void should_surviveACutLine() throws IOException {
        var first = UUID.randomUUID();
        var second = UUID.randomUUID();
        log().append(first, WHEN);
        Files.writeString(
                directory.resolve(ClosureLog.FILE),
                "\n{\"accountId\":\"not-an-id\",\"closedAt\":\"2027-01-15T23:00:00Z\"}\n{\"accountId\":\"cut",
                java.nio.file.StandardOpenOption.APPEND);

        log().append(second, WHEN);

        assertThat(log().read())
                .containsExactly(new ClosureRecords.Closure(first, WHEN), new ClosureRecords.Closure(second, WHEN));
    }
}
