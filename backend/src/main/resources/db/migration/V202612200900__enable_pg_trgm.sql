-- Trigram indexes for case-insensitive substring search (db-standards: pg_trgm GIN for search).
-- pg_trgm is a trusted extension (PostgreSQL 13+): the database owner can create it.
create extension if not exists pg_trgm;
