-- Booking invariants enforced by the database whatever the code does (ADR-001 §4), version 1: the booking guard and
-- the counter triggers. Slice 3 adds the waitlist triggers here. Repeatable: re-run when edited. A SQLSTATE of class
-- SB means the application's own checks failed.

-- Invariant: a booking starts Confirmed with a customer, leaves Confirmed at most once, never moves to another class,
-- and its customer can only be removed (anonymisation), never changed.
create or replace function bookings_guard() returns trigger
    language plpgsql
as
$$
begin
    if tg_op = 'INSERT' then
        if new.status <> 'CONFIRMED' then
            raise exception 'a booking starts as CONFIRMED' using errcode = 'SB010';
        end if;
        if new.customer_id is null then
            raise exception 'a new booking has a customer' using errcode = 'SB011';
        end if;
    else
        if new.status is distinct from old.status and old.status <> 'CONFIRMED' then
            raise exception 'a cancelled booking does not change status' using errcode = 'SB001';
        end if;
        if new.class_id is distinct from old.class_id then
            raise exception 'a booking does not change class' using errcode = 'SB012';
        end if;
        if new.customer_id is distinct from old.customer_id and new.customer_id is not null then
            raise exception 'a booking does not change customer' using errcode = 'SB013';
        end if;
    end if;
    return new;
end;
$$;

create or replace trigger trg_bookings_guard
    before insert or update
    on bookings
    for each row
execute function bookings_guard();

-- Invariant: classes.confirmed_count is the number of Confirmed bookings of the class, and has_history says there has
-- ever been one. With ck_classes_confirmed_within_capacity and ck_classes_cancelled_empty this makes overbooking and
-- a Confirmed booking on a Cancelled class impossible. The class version is not touched: it is for staff edits.
create or replace function bookings_counts() returns trigger
    language plpgsql
as
$$
begin
    if tg_op = 'INSERT' then
        update classes set confirmed_count = confirmed_count + 1, has_history = true where id = new.class_id;
    elsif tg_op = 'DELETE' then
        -- The application deletes no bookings; plain SQL that does must not lose the seat for good.
        if old.status = 'CONFIRMED' then
            update classes set confirmed_count = confirmed_count - 1 where id = old.class_id;
        end if;
    elsif old.status = 'CONFIRMED' and new.status <> 'CONFIRMED' then
        update classes set confirmed_count = confirmed_count - 1 where id = new.class_id;
    end if;
    return null;
end;
$$;

create or replace trigger trg_bookings_counts
    after insert or delete or update of status
    on bookings
    for each row
execute function bookings_counts();
