-- Single-use emailed links (ADR-004): the token itself is never stored, only its SHA-256.
-- SECRET: token_hash. PII-contact: new_email.
create table account_tokens (
    id            uuid        not null,
    account_id    uuid        not null,
    purpose       text        not null,
    token_hash    bytea       not null,
    new_email     text,
    expires_at    timestamptz not null,
    consumed_at   timestamptz,
    superseded_at timestamptz,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now(),
    created_by    uuid,
    updated_by    uuid,
    version       bigint      not null default 0,
    constraint pk_account_tokens primary key (id),
    constraint fk_account_tokens_account_id foreign key (account_id) references accounts (id) on delete cascade,
    constraint ck_account_tokens_purpose check (purpose in ('CONFIRM_EMAIL', 'RESET_PASSWORD', 'SET_PASSWORD', 'CHANGE_EMAIL')),
    constraint ck_account_tokens_hash_length check (octet_length(token_hash) = 32),
    constraint ck_account_tokens_new_email check ((purpose = 'CHANGE_EMAIL') = (new_email is not null)),
    constraint ck_account_tokens_new_email_form check (new_email is null or (new_email = lower(new_email) and char_length(new_email) <= 254)),
    constraint ck_account_tokens_expiry check (expires_at > created_at),
    constraint ck_account_tokens_single_end check (not (consumed_at is not null and superseded_at is not null))
);

-- Serves: link check and use, where token_hash = :sha256.
create unique index uq_account_tokens_token_hash on account_tokens (token_hash);
-- Serves: the FK, and superseding open links: where account_id = ? and purpose = ? and consumed_at is null and superseded_at is null.
create index ix_account_tokens_account_purpose on account_tokens (account_id, purpose);
