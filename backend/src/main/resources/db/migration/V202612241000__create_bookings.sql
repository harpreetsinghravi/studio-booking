-- Bookings (data-model.md "bookings", ADR-001). Additive. promoted_from_entry_id and ck_bookings_promotion_pair come
-- with the waitlist (slice 3). The guard and counter triggers are in R__booking_invariants.sql.
create table bookings (
    id           uuid        not null,
    class_id     uuid        not null,
    customer_id  uuid,
    status       text        not null,
    source       text        not null,
    booked_at    timestamptz not null,
    cancel_by    timestamptz not null,
    cancelled_at timestamptz,
    cancelled_by uuid,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    created_by   uuid,
    updated_by   uuid,
    version      bigint      not null default 0,
    constraint pk_bookings primary key (id),
    constraint fk_bookings_class_id foreign key (class_id) references classes (id) on delete restrict,
    constraint fk_bookings_customer_id foreign key (customer_id) references accounts (id) on delete set null,
    constraint ck_bookings_status check (status in
        ('CONFIRMED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STAFF', 'CANCELLED_BY_STUDIO')),
    constraint ck_bookings_source check (source in ('SELF', 'STAFF', 'PROMOTION')),
    constraint ck_bookings_cancelled_pair check ((status = 'CONFIRMED') = (cancelled_at is null))
);

-- Serves: the foreign key; roster where class_id = ? and status = 'CONFIRMED'; class cancel bulk update.
create index ix_bookings_class_id_status on bookings (class_id, status);
-- Serves: RULE-02 (one seat per customer and class); "my state for this class".
create unique index uq_bookings_class_customer_confirmed on bookings (class_id, customer_id) where status = 'CONFIRMED';
-- Serves: the foreign key (on delete set null); My bookings; closure; anonymisation by customer.
create index ix_bookings_customer_id on bookings (customer_id);
