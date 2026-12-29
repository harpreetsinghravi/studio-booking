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
        assertThat(log().read().closures()).isEmpty();
        assertThat(log().exists()).isFalse();
    }

    @Test
    @DisplayName("A line cut short by a crash doesn't take the next one with it, and unreadable lines are counted")
    void should_surviveACutLine() throws IOException {
        var first = UUID.randomUUID();
        var second = UUID.randomUUID();
        log().append(first, WHEN);
        Files.writeString(
                directory.resolve(ClosureLog.FILE),
                "\n{\"accountId\":\"not-an-id\",\"closedAt\":\"2027-01-15T23:00:00Z\"}\n{\"accountId\":\"cut",
                java.nio.file.StandardOpenOption.APPEND);

        log().append(second, WHEN);

        var contents = log().read();
        assertThat(contents.closures())
                .containsExactly(new ClosureRecords.Closure(first, WHEN), new ClosureRecords.Closure(second, WHEN));
        assertThat(contents.unreadable()).isEqualTo(2);
    }

    @Test
    @DisplayName("Bytes that are not text, and the zeros a crash can leave, cost their own line and no other")
    void should_readAroundRubbish() throws IOException {
        var first = UUID.randomUUID();
        var second = UUID.randomUUID();
        log().append(first, WHEN);
        Files.write(
                directory.resolve(ClosureLog.FILE),
                new byte[] {(byte) 0xff, (byte) 0xfe, 'x', '\n', 0, 0, 0, 0, '\n', '5', '\n'},
                java.nio.file.StandardOpenOption.APPEND);
        log().append(second, WHEN);

        var contents = log().read();

        assertThat(contents.closures())
                .extracting(ClosureRecords.Closure::accountId)
                .containsExactly(first, second);
        assertThat(contents.unreadable()).isEqualTo(3);
    }

    @Test
    @DisplayName("The file is created once, and what it holds stays")
    void should_createTheFileOnlyWhenItIsMissing() {
        assertThat(log().createIfMissing()).isTrue();
        assertThat(log().exists()).isTrue();
        var id = UUID.randomUUID();
        log().append(id, WHEN);

        assertThat(log().createIfMissing()).isFalse();
        assertThat(log().read().closures()).containsExactly(new ClosureRecords.Closure(id, WHEN));
    }
}
