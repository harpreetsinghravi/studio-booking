package com.example.studiobooking.privacy;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * The closure log outside the database (ADR-006): one JSON line per closed account, its id, the time and why
 * (CUSTOMER or INACTIVITY), nothing else. A restore of an older dump brings closed accounts back; this file is how they
 * are closed again. Lines older than the oldest backup are pruned (NFR-17).
 */
@Component
@EnableConfigurationProperties(ClosureLogProperties.class)
class ClosureLog {

    static final String FILE = "closures.jsonl";

    /** As long as the oldest backup is kept (NFR-17, ADR-006). */
    static final Duration KEPT = Duration.ofDays(30);

    private static final Logger log = LoggerFactory.getLogger(ClosureLog.class);

    private final Path directory;
    private final JsonMapper json;

    ClosureLog(ClosureLogProperties properties, JsonMapper json) {
        this.directory = Path.of(properties.dir());
        this.json = json;
    }

    /** Writes the line and forces it to the disk before returning. */
    synchronized void append(UUID accountId, Instant closedAt, ClosureReason reason) {
        var entry = new LinkedHashMap<String, String>();
        entry.put("accountId", accountId.toString());
        entry.put("closedAt", closedAt.toString());
        entry.put("reason", reason.name());
        var line = json.writeValueAsString(entry) + "\n";
        try {
            Files.createDirectories(directory);
            try (var file = FileChannel.open(
                    directory.resolve(FILE),
                    StandardOpenOption.CREATE,
                    StandardOpenOption.READ,
                    StandardOpenOption.WRITE)) {
                var end = file.size();
                // A line cut short by a crash must not take this one with it.
                if (end > 0) {
                    var last = ByteBuffer.allocate(1);
                    file.read(last, end - 1);
                    if (last.get(0) != '\n') {
                        line = "\n" + line;
                    }
                }
                var bytes = ByteBuffer.wrap(line.getBytes(StandardCharsets.UTF_8));
                while (bytes.hasRemaining()) {
                    end += file.write(bytes, end);
                }
                file.force(true);
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** What the file holds. {@code unreadable} counts the lines that name no closure. */
    record Contents(List<ClosureRecords.Closure> closures, int unreadable) {}

    boolean exists() {
        return Files.isRegularFile(directory.resolve(FILE));
    }

    /** The path, for the operator's messages. */
    Path file() {
        return directory.resolve(FILE);
    }

    /**
     * Creates an empty file if there is none, and opens it for reading and writing, so that a volume that can't be
     * used is found at start-up and not at the first closure. True when the file was created.
     */
    synchronized boolean createIfMissing() {
        try {
            Files.createDirectories(directory);
            var created = !Files.exists(file());
            try (var file = FileChannel.open(
                    file(), StandardOpenOption.CREATE, StandardOpenOption.READ, StandardOpenOption.WRITE)) {
                file.force(true);
            }
            return created;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /**
     * Every closure in the file; none if there is no file yet. A line that can't be read is reported by number and
     * counted, and the others are still read, whatever bytes it holds.
     */
    synchronized Contents read() {
        var file = file();
        var found = new ArrayList<ClosureRecords.Closure>();
        var unreadable = 0;
        if (!Files.exists(file)) {
            return new Contents(found, 0);
        }
        try {
            // Not readAllLines: one byte that isn't UTF-8 would make it give up the whole file.
            var lines = new String(Files.readAllBytes(file), StandardCharsets.UTF_8)
                    .lines()
                    .toList();
            for (int number = 1; number <= lines.size(); number++) {
                var line = lines.get(number - 1);
                if (line.isBlank()) {
                    continue;
                }
                try {
                    found.add(parse(line));
                } catch (JacksonException | IllegalArgumentException | DateTimeParseException e) {
                    unreadable++;
                    log.error("closure-log unreadable line={}", number);
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return new Contents(found, unreadable);
    }

    /** A line written before the reason was kept is a closure by its customer. */
    private ClosureRecords.Closure parse(String line) {
        var entry = json.readTree(line);
        var reason = entry.path("reason").asString("");
        return new ClosureRecords.Closure(
                UUID.fromString(entry.path("accountId").asString("")),
                Instant.parse(entry.path("closedAt").asString("")),
                ClosureReason.INACTIVITY.name().equals(reason) ? ClosureReason.INACTIVITY : ClosureReason.CUSTOMER);
    }

    /**
     * Removes the lines of closures before {@code cutoff}, by writing the rest to a new file and putting it in the old
     * one's place in one step, so that a crash leaves one of the two whole. A line that can't be read is kept: the
     * operator has to see it. Returns how many lines went.
     */
    synchronized int prune(Instant cutoff) {
        if (!exists()) {
            return 0;
        }
        try {
            // One byte, one character: a line that isn't UTF-8 is written back exactly as it was.
            var lines = new String(Files.readAllBytes(file()), StandardCharsets.ISO_8859_1)
                    .lines()
                    .toList();
            var kept = new StringBuilder();
            var removed = 0;
            for (var line : lines) {
                if (isOlder(line, cutoff)) {
                    removed++;
                } else {
                    kept.append(line).append('\n');
                }
            }
            if (removed == 0) {
                return 0;
            }
            var next = directory.resolve(FILE + ".next");
            try (var file = FileChannel.open(
                    next, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE)) {
                var bytes = ByteBuffer.wrap(kept.toString().getBytes(StandardCharsets.ISO_8859_1));
                while (bytes.hasRemaining()) {
                    file.write(bytes);
                }
                file.force(true);
            }
            Files.move(next, file(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            return removed;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private boolean isOlder(String line, Instant cutoff) {
        if (line.isBlank()) {
            return false;
        }
        try {
            var utf8 = new String(line.getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
            return parse(utf8).closedAt().isBefore(cutoff);
        } catch (JacksonException | IllegalArgumentException | DateTimeParseException e) {
            return false;
        }
    }
}
