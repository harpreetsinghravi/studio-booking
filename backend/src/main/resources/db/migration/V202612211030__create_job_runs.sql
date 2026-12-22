-- One row per scheduled job: run log and catch-up slot (ADR-002). No personal data.
create table job_runs (
    id                    uuid         not null,
    job_name              text         not null,
    last_started_at       timestamptz,
    last_succeeded_at     timestamptz,
    last_succeeded_due_at timestamptz,
    last_failed_at        timestamptz,
    last_error            varchar(200),
    created_at            timestamptz  not null default now(),
    updated_at            timestamptz  not null default now(),
    created_by            uuid,
    updated_by            uuid,
    version               bigint       not null default 0,
    constraint pk_job_runs primary key (id),
    constraint uq_job_runs_job_name unique (job_name),
    constraint ck_job_runs_job_name check (job_name in ('waitlist-closure', 'email-sender', 'daily-run'))
);

-- The three jobs exist from the start, so the job code only ever updates its own row.
insert into job_runs (id, job_name)
values (uuidv7(), 'waitlist-closure'),
       (uuidv7(), 'email-sender'),
       (uuidv7(), 'daily-run');
