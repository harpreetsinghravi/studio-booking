-- LOCAL DEVELOPMENT ONLY. Loaded by the "local" profile (spring.flyway.locations), never by the gate, the full
-- profile, CI or production. Fictional staff on reserved example.com addresses (NFR-27).
--
-- Both accounts share the dev-only password "terracotta glaze kiln 22" (documented in the README). Only its bcrypt
-- hash is stored here. Olu is an Active admin, so no first-admin invitation is sent on a seeded database.
insert into accounts (id, role, status, name, email, password_hash, created_by, updated_by)
values (uuidv7(), 'ADMIN', 'ACTIVE', 'Olu Adeyemi', 'owner@example.com',
        '{bcrypt}$2a$10$xm7EobFWHgH38K/CVFFf6Okn3W5CB7WSyiB6Fcy40.xu/smXXZFTm',
        '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'),
       (uuidv7(), 'TEACHER', 'ACTIVE', 'Mira Chen', 'mira@example.com',
        '{bcrypt}$2a$10$xm7EobFWHgH38K/CVFFf6Okn3W5CB7WSyiB6Fcy40.xu/smXXZFTm',
        '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000')
on conflict (email) do nothing;
