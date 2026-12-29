-- Closed accounts (data-model.md "account_closures", ADR-006): the write-ahead source of the closure log. Additive:
-- only creates. No foreign key: the account row is deleted. An id and two times, nothing about the person.

create table account_closures (
    id          uuid        not null,
    account_id  uuid        not null,
    closed_at   timestamptz not null,
    reason      text        not null,
    exported_at timestamptz,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    created_by  uuid,
    updated_by  uuid,
    version     bigint      not null default 0,
    constraint pk_account_closures primary key (id),
    -- Serves: one closure per account; the lookup of a replay.
    constraint uq_account_closures_account_id unique (account_id),
    constraint ck_account_closures_reason check (reason in ('CUSTOMER', 'INACTIVITY'))
);
