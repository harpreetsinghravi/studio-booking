-- Attendance marks (data-model.md "attendance_marks", FR-69, RULE-12). Additive: only creates.
-- No row means Unmarked. Who it was is known through the booking only.

create table attendance_marks (
    id              uuid        not null,
    booking_id      uuid        not null,
    value           text        not null,
    first_marked_at timestamptz not null,
    first_marked_by uuid        not null,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    created_by      uuid,
    updated_by      uuid,
    version         bigint      not null default 0,
    constraint pk_attendance_marks primary key (id),
    constraint fk_attendance_marks_booking_id foreign key (booking_id) references bookings (id) on delete restrict,
    constraint ck_attendance_marks_value check (value in ('ATTENDED', 'NO_SHOW')),
    -- Serves: the foreign key; the roster and My bookings join; one mark per booking.
    constraint uq_attendance_marks_booking_id unique (booking_id)
);
