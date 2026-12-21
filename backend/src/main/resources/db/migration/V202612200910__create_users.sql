-- Users who can sign in, and their roles. PII: email, display_name (PII); password_hash (SECRET).
create table users (
    id                    uuid        not null,
    email                 text        not null,
    display_name          text        not null,
    password_hash         text        not null,
    status                text        not null default 'ACTIVE',
    failed_login_attempts integer     not null default 0,
    last_failed_login_at  timestamptz,
    locked_until          timestamptz,
    version               bigint      not null default 0,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now(),
    created_by            uuid,
    updated_by            uuid,
    constraint pk_users primary key (id),
    constraint ck_users_status check (status in ('ACTIVE', 'LOCKED', 'DISABLED')),
    constraint ck_users_email_length check (char_length(email) between 3 and 254),
    constraint ck_users_email_lower check (email = lower(email)),
    constraint ck_users_display_name_length check (char_length(display_name) between 1 and 100),
    constraint ck_users_failed_login_attempts check (failed_login_attempts >= 0)
);

-- Sign-in lookup and uniqueness. Emails are stored lower-case (ck_users_email_lower).
create unique index uq_users_email on users (email);
-- User list: default sort and the created-at sorts.
create index ix_users_display_name on users (display_name, id);
create index ix_users_created_at on users (created_at, id);
-- User list: "q" search in display name and email.
create index ix_users_display_name_trgm on users using gin (lower(display_name) gin_trgm_ops);
create index ix_users_email_trgm on users using gin (email gin_trgm_ops);

create table user_roles (
    user_id uuid not null,
    role    text not null,
    constraint pk_user_roles primary key (user_id, role),
    constraint fk_user_roles_user_id foreign key (user_id) references users (id) on delete cascade,
    constraint ck_user_roles_role check (role in ('ADMIN', 'USER'))
);
-- pk_user_roles (user_id, role) also serves the FK and the role filter's EXISTS lookup.
