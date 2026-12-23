-- Classes and their seat counters (data-model.md "classes", ADR-001, ADR-003). The counters, has_history,
-- waitlist_closed_at and identity_retained_until are here from the start; bookings and waitlists arrive with their
-- triggers in later migrations, so until then the counters stay 0. No personal data: teacher_id points at staff.
create table classes (
    id                      uuid          not null,
    title                   varchar(80)   not null,
    description             varchar(1000) not null,
    start_at                timestamptz   not null,
    duration_minutes        smallint      not null,
    teacher_id              uuid          not null,
    capacity                smallint      not null,
    price_usd               numeric(5, 2),
    status                  text          not null,
    cancelled_at            timestamptz,
    cancelled_by            uuid,
    confirmed_count         smallint      not null default 0,
    waiting_count           integer       not null default 0,
    has_history             boolean       not null default false,
    waitlist_closed_at      timestamptz,
    identity_retained_until timestamptz   not null,
    identity_removed_at     timestamptz,
    created_at              timestamptz   not null default now(),
    updated_at              timestamptz   not null default now(),
    created_by              uuid,
    updated_by              uuid,
    version                 bigint        not null default 0,
    constraint pk_classes primary key (id),
    constraint fk_classes_teacher_id foreign key (teacher_id) references accounts (id) on delete restrict,
    constraint ck_classes_title_length check (char_length(btrim(title)) between 3 and 80),
    constraint ck_classes_description_length check (char_length(btrim(description)) between 10 and 1000),
    constraint ck_classes_duration check (duration_minutes between 30 and 480 and duration_minutes % 15 = 0),
    constraint ck_classes_capacity check (capacity between 1 and 30),
    constraint ck_classes_price check (price_usd between 0.00 and 999.99),
    constraint ck_classes_status check (status in ('SCHEDULED', 'CANCELLED')),
    constraint ck_classes_cancelled_pair check ((status = 'CANCELLED') = (cancelled_at is not null)),
    constraint ck_classes_cancelled_empty check (status <> 'CANCELLED' or (confirmed_count = 0 and waiting_count = 0)),
    constraint ck_classes_confirmed_within_capacity check (confirmed_count between 0 and capacity),
    constraint ck_classes_waiting_nonneg check (waiting_count >= 0)
);

-- Serves: public schedule where start_at > :now order by start_at, id (paged); staff list
-- where start_at >= :recentFrom order by start_at.
create index ix_classes_start_at on classes (start_at, id);
-- Serves: the foreign key; FR-78 count(*) where teacher_id = ? and status = 'SCHEDULED' and start_at > :now.
create index ix_classes_teacher_id_start_at on classes (teacher_id, start_at);
-- Serves: waitlist cut-off job where waitlist_closed_at is null and start_at <= :now + 2h.
create index ix_classes_waitlist_open on classes (start_at) where waitlist_closed_at is null;
-- Serves: daily anonymisation where identity_retained_until < :runAt and identity_removed_at is null.
create index ix_classes_identity_due on classes (identity_retained_until) where identity_removed_at is null;
