-- Transactional email outbox (ADR-005). Rows are written in the business transaction and sent by the sender job.
-- PII-contact: recipient_email and payload (names, link URLs). Kept 30 days after finishing (NFR-28).
-- The template CHECK lists all ten templates now, so later increments need no constraint change.
create table email_outbox (
    id              uuid         not null,
    template        text         not null,
    recipient_email text         not null,
    payload         jsonb        not null,
    status          text         not null default 'PENDING',
    attempts        smallint     not null default 0,
    next_attempt_at timestamptz  not null,
    claimed_until   timestamptz,
    last_error      varchar(200),
    sent_at         timestamptz,
    finished_at     timestamptz,
    created_at      timestamptz  not null default now(),
    updated_at      timestamptz  not null default now(),
    created_by      uuid,
    updated_by      uuid,
    version         bigint       not null default 0,
    constraint pk_email_outbox primary key (id),
    constraint ck_email_outbox_template check (template in (
        'CONFIRM_EMAIL', 'RESET_PASSWORD', 'SET_PASSWORD', 'BOOKING_CONFIRMED', 'SEAT_PROMOTED',
        'BOOKING_CANCELLED', 'WAITLIST_CLOSED', 'CLASS_CANCELLED', 'DELETION_WARNING', 'ACCOUNT_CLOSED')),
    constraint ck_email_outbox_recipient_length check (char_length(recipient_email) <= 254),
    constraint ck_email_outbox_payload_object check (jsonb_typeof(payload) = 'object'),
    constraint ck_email_outbox_status check (status in ('PENDING', 'SENT', 'FAILED')),
    constraint ck_email_outbox_attempts check (attempts between 0 and 7),
    constraint ck_email_outbox_finished check ((status in ('SENT', 'FAILED')) = (finished_at is not null))
);

-- Serves the sender claim: where status = 'PENDING' and next_attempt_at <= :now
-- and (claimed_until is null or claimed_until < :now) order by next_attempt_at limit 20 for update skip locked.
create index ix_email_outbox_due on email_outbox (next_attempt_at) where status = 'PENDING';
-- Serves the daily purge: where finished_at < :runAt - 30 days.
create index ix_email_outbox_finished_at on email_outbox (finished_at) where finished_at is not null;
