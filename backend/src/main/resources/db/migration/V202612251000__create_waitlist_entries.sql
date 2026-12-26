-- Waitlist entries (data-model.md "waitlist_entries", ADR-001). Additive. The guard, counter and "never booked and
-- waiting" triggers are in R__booking_invariants.sql.

-- Join order (ADR-001 §5): drawn while the class lock is held, so it cannot depend on a clock.
create sequence waitlist_queue_no_seq;

create table waitlist_entries (
    id          uuid        not null,
    class_id    uuid        not null,
    customer_id uuid,
    queue_no    bigint      not null default nextval('waitlist_queue_no_seq'),
    status      text        not null,
    source      text        not null,
    joined_at   timestamptz not null,
    ended_at    timestamptz,
    ended_by    uuid,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    created_by  uuid,
    updated_by  uuid,
    version     bigint      not null default 0,
    constraint pk_waitlist_entries primary key (id),
    constraint fk_waitlist_entries_class_id foreign key (class_id) references classes (id) on delete restrict,
    constraint fk_waitlist_entries_customer_id foreign key (customer_id) references accounts (id) on delete set null,
    constraint uq_waitlist_entries_queue_no unique (queue_no),
    constraint ck_waitlist_entries_status check (status in
        ('WAITING', 'PROMOTED', 'LEFT', 'NOT_PROMOTED', 'CANCELLED_BY_STUDIO')),
    constraint ck_waitlist_entries_source check (source in ('SELF', 'STAFF')),
    constraint ck_waitlist_entries_ended_pair check ((status = 'WAITING') = (ended_at is null))
);

alter sequence waitlist_queue_no_seq owned by waitlist_entries.queue_no;

-- Serves: the foreign key; earliest Waiting by queue_no; positions; bulk close at the cut-off.
create index ix_waitlist_entries_class_status_queue on waitlist_entries (class_id, status, queue_no);
-- Serves: RULE-02 (one Waiting entry per customer and class); "my state for this class".
create unique index uq_waitlist_entries_class_customer_waiting on waitlist_entries (class_id, customer_id)
    where status = 'WAITING';
-- Serves: the foreign key (on delete set null); My bookings; data export; closure.
create index ix_waitlist_entries_customer_id on waitlist_entries (customer_id);
