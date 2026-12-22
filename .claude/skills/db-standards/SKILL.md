---
name: db-standards
description: Factory PostgreSQL 18 + Flyway standards (naming, keys, audit columns, types, constraints, indexes, migrations, destructive-change rules). Load when designing data models or writing migrations/entities.
user-invocable: false
paths: "**/db/migration/**"
---

# Database standards (condensed)
Full rationale: factory repo `docs/architecture/database-architecture.md`.

- **Naming:** snake_case; plural tables; FK `<entity>_id`; explicit constraint names `pk_ fk_ uq_ ck_ ix_`.
- **Keys:** `id uuid` (UUIDv7). Never expose sequential IDs.
- **Audit columns on every table:** `created_at timestamptz not null default now()`, `updated_at timestamptz not null`, `created_by uuid`, `updated_by uuid`, `version bigint not null default 0`. Soft delete `deleted_at timestamptz` only where required, with partial indexes.
- **Types:** `timestamptz` (never `timestamp`), `numeric(p,s)` for money, `text`/`varchar(n)` with limits, status as `text` + `CHECK (... in (...))`, `jsonb` only for truly schemaless data.
- **Integrity:** NOT NULL by default; every FK declared with explicit `ON DELETE` (default RESTRICT); business uniqueness as constraints; case-insensitive email via unique index on `lower(email)`.
- **Indexes:** every FK; every list filter + default sort (composite e.g. `(status, created_at desc)`); `pg_trgm` GIN for substring search. Document the query each index serves.
- **Migrations (Flyway):** `backend/src/main/resources/db/migration/V<yyyyMMddHHmm>__<desc>.sql`; immutable once merged; one concern per migration; repeatable `R__` for views/functions; seed demo data only in a local-profile location.
- **Destructive changes** (DROP, data-losing ALTER, TRUNCATE, mass UPDATE/DELETE): STOP. They require human `X-db-destructive` approval and the expand → migrate → contract pattern across releases.
- **PII:** classify every column (`PUBLIC/INTERNAL/PII/SECRET`) in `data-model.md`. Store passwords as hashes only.
