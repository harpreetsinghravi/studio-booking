-- Customers and staff in one table (ADR-004, data-model.md "accounts"). Replaces the template's users + user_roles:
-- nothing was merged and no shared database exists, so no expand/contract is needed.
-- PII: name, email, phone (PII-contact); password_hash (SECRET); activity timestamps (PII-behavioural).
create table accounts (
    id                   uuid         not null,
    role                 text         not null,
    status               text         not null,
    name                 varchar(100) not null,
    email                text,
    phone                varchar(20),
    password_hash        text,
    adult_confirmed_at   timestamptz,
    email_confirmed_at   timestamptz,
    last_sign_in_at      timestamptz,
    last_booking_at      timestamptz,
    inactivity_warned_at timestamptz,
    deletion_due_at      timestamptz,
    session_epoch        integer      not null default 0,
    deactivated_at       timestamptz,
    created_at           timestamptz  not null default now(),
    updated_at           timestamptz  not null default now(),
    created_by           uuid,
    updated_by           uuid,
    version              bigint       not null default 0,
    constraint pk_accounts primary key (id),
    constraint ck_accounts_role check (role in ('CUSTOMER', 'TEACHER', 'ADMIN')),
    -- Customers are Unconfirmed or Active; staff are Invited, Active or Deactivated.
    constraint ck_accounts_status check (
        (role = 'CUSTOMER' and status in ('UNCONFIRMED', 'ACTIVE'))
        or (role in ('TEACHER', 'ADMIN') and status in ('INVITED', 'ACTIVE', 'DEACTIVATED'))),
    constraint ck_accounts_name_length check (char_length(btrim(name)) between 1 and 100),
    constraint ck_accounts_email_lower check (email = lower(email)),
    constraint ck_accounts_email_length check (char_length(email) <= 254),
    -- Deactivation erases the address (FR-77); every other account has one.
    constraint ck_accounts_email_presence check ((email is null) = (status = 'DEACTIVATED')),
    constraint ck_accounts_phone check (phone is null or (role = 'CUSTOMER' and phone ~ '^[0-9 +()-]{7,20}$')),
    -- A password hash is absent only before the first set-password (Invited) or after deactivation.
    constraint ck_accounts_password_presence check (
        password_hash is not null or status in ('INVITED', 'DEACTIVATED')),
    constraint ck_accounts_adult check ((role = 'CUSTOMER') = (adult_confirmed_at is not null)),
    constraint ck_accounts_confirmed check (
        role <> 'CUSTOMER' or ((status = 'ACTIVE') = (email_confirmed_at is not null))),
    constraint ck_accounts_warning_pair check ((inactivity_warned_at is null) = (deletion_due_at is null)),
    constraint ck_accounts_session_epoch check (session_epoch >= 0),
    constraint ck_accounts_deactivated check ((status = 'DEACTIVATED') = (deactivated_at is not null))
);

-- One email per person across customers and staff (FR-11, FR-76); emails are stored lower-case.
-- Serves: sign-in, sign-up and invite duplicate checks, reset lookup: where email = lower(:email).
create unique index uq_accounts_email on accounts (email);
-- Serves: staff list where role in ('TEACHER','ADMIN') order by name, id (paged); teacher picker
-- (role in (...) and status = 'ACTIVE'); RULE-20 where role = 'ADMIN' and status = 'ACTIVE' for update.
create index ix_accounts_role_status_name on accounts (role, status, name, id);
-- Serves: FR-71 customer search, lower(name) like %q% and email like %q% (q of 3 or more characters).
create index ix_accounts_customer_name_trgm on accounts using gin (lower(name) gin_trgm_ops) where role = 'CUSTOMER';
create index ix_accounts_customer_email_trgm on accounts using gin (email gin_trgm_ops) where role = 'CUSTOMER';
