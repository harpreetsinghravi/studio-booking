# Java 25 idioms

Source: OpenJDK JDK 25 project page (feature list, fetched 2026-12-19). JDK 25 is an LTS (GA 2025-09-16).

## Use (final features)
- **Records** for DTOs, value objects, events and `@ConfigurationProperties`. Validate invariants in compact constructors.
- **Sealed interfaces + records + pattern-matching `switch`** for closed result types (e.g., `sealed interface TransitionResult permits Ok, Rejected`). The switch is exhaustive, so there's no `default`.
- **Flexible constructor bodies** (JEP 513, final in 25): validate arguments before `super(...)`.
- **Scoped Values** (JEP 506, final in 25): prefer them over `ThreadLocal` for request-scoped context in new code where Spring doesn't already provide it. Keep MDC/SecurityContext as Spring manages them.
- **Virtual threads** (enabled via Spring property). Since JDK 24, `synchronized` no longer pins carriers (JEP 491). Still avoid long blocking inside `synchronized` in hot paths.
- `var` for local variables when the type is obvious from the right-hand side. Text blocks for SQL in `@Query` and test JSON. `Stream.toList()`. `SequencedCollection.getFirst()/getLast()`.
- **Compact object headers** (JEP 519, product feature): consider `-XX:+UseCompactObjectHeaders` in the container JVM options after a load test (optional).
- **AOT cache** (JEP 514/515): optional start-up optimisation in the Docker image (later phase).

## Avoid
- Preview or incubator features (`--enable-preview`): Structured Concurrency (5th preview), Stable Values (preview), primitive patterns (3rd preview), Vector API (incubator), PEM encodings (preview). Never in factory apps.
- Module import declarations (JEP 511) and compact source files (JEP 512) in application code (they're for scripts and learning; explicit imports are clearer for review).
- `Optional` as a field or parameter type (return type only). Checked-exception gymnastics: use domain runtime exceptions mapped by the advice.
- `java.util.Date`/`Calendar`: use `java.time` (`Instant` for timestamps, `LocalDate` for dates, `ZoneId` explicitly).
- Null as a meaning: annotate APIs with JSpecify (`@NullMarked` per package, `@Nullable` where needed). Spring 7 APIs are JSpecify-annotated.
