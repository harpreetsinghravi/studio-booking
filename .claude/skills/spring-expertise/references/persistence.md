# Persistence: JPA / Hibernate 7 / Flyway / transactions

Sources: Vlad Mihalcea, "Hibernate performance tuning tips", "Spring Transaction Best Practices", "The best UUID type for a database Primary Key" (vladmihalcea.com) · Boot 4.2 reference (data) · factory `db-standards` skill and `docs/architecture/database-architecture.md`.

## 1. Identifiers
- Factory decision (kept): `id uuid` primary keys, **UUIDv7** (time-ordered, so far less B-tree fragmentation than random v4). PostgreSQL 18 `uuidv7()` is verified.
- Expert counterpoint (Vlad Mihalcea): 128-bit keys are larger than a `bigint` TSID, and every FK pays for it. We accept that cost because ids appear in URLs and the API, so non-enumerable ids reduce BOLA probing and leak no volume information, and clients and tests can create ids. Revisit for very high-volume tables (ADR).
- Mapping: `@Id @UuidGenerator(style = UuidGenerator.Style.VERSION_7)` (verified in Hibernate 7.4.18). The id is assigned at persist. Never use `GenerationType.IDENTITY` (it breaks JDBC batching).
- **Version must stay `null` until the first persist.** Map it as `@Version Long version` and return the `Long` from `getVersion()`. Spring Data decides new vs existing by a null version (read through the getter). A getter that defaults to `0` makes `save()` call `merge()` on a new entity; the merge copies collections and the first version becomes 1, so every client ETag is off by one (bug found and fixed in the template, 2026-12-20).

## 2. Entities
- `BaseEntity`: `id`, `@Version long version`, auditing (`@CreatedDate`, `@LastModifiedDate`, `@CreatedBy`, `@LastModifiedBy` via `AuditorAware` from the security context), `Instant` types.
- `equals`/`hashCode` on `id` only, with a null-safe class check. `hashCode` returns `getClass().hashCode()` (stable across persist).
- Associations: `@ManyToOne(fetch = LAZY, optional = false)` always (the JPA default is EAGER). Avoid `@ManyToMany`; use a join entity. `@OneToMany` only when the parent truly owns a small collection. Keep both sides synchronised with add/remove helpers. Prefer a `Set` for owned collections.
- Enums: `@Enumerated(EnumType.STRING)`, backed by a `text` column + CHECK constraint (in the migration).
- Entities keep invariants: no public setters for state transitions. Use intention-revealing methods (`ticket.close(by, clock)`).
- Never expose entities from services. Map to DTO records (MapStruct) inside the transaction.

## 3. Queries and fetching
- Read paths: **DTO projections** (interface or record projections, or `@Query` with `select new ...`) for lists. No entity loading for read-only views.
- Detail views that need associations: `@EntityGraph` or `JOIN FETCH`. Never fetch-join a collection together with pagination (Hibernate pages in memory, HHH000104). Fetch ids page first, then the details.
- Filtering: Spring Data `Specification`s with allow-listed fields.
- Bulk changes: `@Modifying` JPQL/SQL updates, not load-and-save loops.
- Avoid `findAll()` without paging. Prefer `getReferenceById` when only an FK reference is needed (avoids a SELECT).

## 4. Transactions
- `@Transactional(readOnly = true)` at service class level, `@Transactional` on write methods (Mihalcea). Never on controllers or repositories you define.
- Keep transactions short: no remote HTTP calls or email sending inside. Publish events and handle them after commit (`@TransactionalEventListener` / `@ApplicationModuleListener`).
- Concurrency: optimistic locking (`@Version`) for user edits. The `version` is exposed as `ETag`, and the client sends `If-Match`. The service compares it with the loaded entity's version before changing it (mismatch → 412). A concurrent commit still raises `ObjectOptimisticLockingFailureException` → 412. Use pessimistic locks only for counters or queues, with a timeout.
- Default isolation (READ COMMITTED) plus optimistic locking. A stricter level only with a documented reason.

## 5. Configuration
```yaml
spring:
  jpa:
    open-in-view: false            # OSIV is an anti-pattern (Mihalcea)
    hibernate.ddl-auto: validate   # Flyway owns the schema
    properties.hibernate:
      jdbc.batch_size: 50
      order_inserts: true
      order_updates: true
      query.in_clause_parameter_padding: true
      connection.provider_disables_autocommit: true
  datasource.hikari:
    auto-commit: false
    maximum-pool-size: 10
```
Plus `hibernate.default_batch_fetch_size: 100` (lazy collections on a page load in one batched query) and `hibernate.query.fail_on_pagination_over_collection_fetch: true`. Verified in the template: the app starts with these, and the user list runs ≤ 3 statements per page (count + page + batched roles). Hibernate ignores unknown property names silently, so keep the names exactly as above. The JDBC URL carries `reWriteBatchedInserts=true`.

## 6. Flyway
- `src/main/resources/db/migration/V<yyyyMMddHHmm>__<snake_description>.sql`. Timestamps avoid merge conflicts between slices. Never edit an applied migration.
- Forward-only. Destructive changes (drop column/table) use expand → migrate → contract across releases and need the X-db-destructive approval.
- Every FK has an index. Constraints (NOT NULL, CHECK, UNIQUE) live in the DB as well as in validation.
- `spring.flyway.clean-disabled=true` (default in recent Flyway) stays true in every profile.

## 7. N+1 guard
Integration tests count SQL statements for list endpoints (Hibernate `Statistics` or datasource-proxy) and assert an upper bound (e.g., ≤ 3 per page). A regression fails G3.
