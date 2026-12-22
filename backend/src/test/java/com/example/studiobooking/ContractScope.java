package com.example.studiobooking;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * Which contract operations the current gate run requires to be implemented (quality-gates.md §2b). gate.sh writes
 * the cumulative scope (scripts/lib/slice-scope.mjs) to the file named by {@code GATE_SCOPE_FILE}, one line per
 * contract operation: {@code <operationId> in|out <increment that delivers it | ->}. Without that file (release gate,
 * no slice-scope.yaml, or a plain {@code ./mvnw verify}) every operation is required.
 */
record ContractScope(Map<String, String> plannedOperations, boolean active) {

    static ContractScope full() {
        return new ContractScope(Map.of(), false);
    }

    static ContractScope fromEnvironment() {
        var file = System.getenv("GATE_SCOPE_FILE");
        if (file == null || file.isBlank() || !"on".equals(System.getenv("GATE_SCOPE"))) {
            return full();
        }
        try {
            return parse(Files.readAllLines(Path.of(file)));
        } catch (IOException e) {
            throw new IllegalStateException("GATE_SCOPE_FILE " + file + " is not readable: " + e.getMessage(), e);
        }
    }

    static ContractScope parse(List<String> lines) {
        var planned = new HashMap<String, String>();
        var any = false;
        for (var line : lines) {
            if (line.isBlank()) {
                continue;
            }
            var parts = line.trim().split("\\s+");
            if (parts.length != 3 || !("in".equals(parts[1]) || "out".equals(parts[1]))) {
                throw new IllegalArgumentException("Bad scope line: " + line);
            }
            any = true;
            if ("out".equals(parts[1])) {
                planned.put(parts[0], parts[2]);
            }
        }
        return any ? new ContractScope(Map.copyOf(planned), true) : full();
    }

    /** The increment that will deliver this operation, or null when it is required now (in scope, or scope is off). */
    @Nullable
    String plannedIn(@Nullable String operationId) {
        return operationId == null ? null : plannedOperations.get(operationId);
    }

    String describe() {
        return active ? plannedOperations.size() + " operations planned in later increments" : "full scope";
    }
}
