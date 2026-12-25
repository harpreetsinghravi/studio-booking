-- Booking and waitlist invariants enforced by the database whatever the code does (ADR-001 §4): the guards, the
-- counter triggers and "never booked and waiting". Repeatable: re-run when edited. A SQLSTATE of class SB means the
-- application's own checks failed.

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

-- Invariant: an entry starts Waiting with a customer, leaves Waiting at most once, never moves to another class or
-- another place in the queue, and its customer can only be removed (anonymisation), never changed.
create or replace function waitlist_entries_guard() returns trigger
    language plpgsql
as
$$
begin
    if tg_op = 'INSERT' then
        if new.status <> 'WAITING' then
            raise exception 'a waitlist entry starts as WAITING' using errcode = 'SB020';
        end if;
        if new.customer_id is null then
            raise exception 'a new waitlist entry has a customer' using errcode = 'SB021';
        end if;
    else
        if new.status is distinct from old.status and old.status <> 'WAITING' then
            raise exception 'an ended waitlist entry does not change status' using errcode = 'SB002';
        end if;
        if new.class_id is distinct from old.class_id then
            raise exception 'a waitlist entry does not change class' using errcode = 'SB022';
        end if;
        if new.customer_id is distinct from old.customer_id and new.customer_id is not null then
            raise exception 'a waitlist entry does not change customer' using errcode = 'SB023';
        end if;
        if new.queue_no is distinct from old.queue_no then
            raise exception 'a waitlist entry keeps its place in the queue' using errcode = 'SB024';
        end if;
    end if;
    return new;
end;
$$;

create or replace trigger trg_waitlist_entries_guard
    before insert or update
    on waitlist_entries
    for each row
execute function waitlist_entries_guard();

-- Invariant: classes.waiting_count is the number of Waiting entries of the class. With ck_classes_cancelled_empty
-- nobody can be Waiting on a Cancelled class.
create or replace function waitlist_entries_counts() returns trigger
    language plpgsql
as
$$
begin
    if tg_op = 'INSERT' then
        update classes set waiting_count = waiting_count + 1, has_history = true where id = new.class_id;
    elsif tg_op = 'DELETE' then
        if old.status = 'WAITING' then
            update classes set waiting_count = waiting_count - 1 where id = old.class_id;
        end if;
    elsif old.status = 'WAITING' and new.status <> 'WAITING' then
        update classes set waiting_count = waiting_count - 1 where id = new.class_id;
    end if;
    return null;
end;
$$;

create or replace trigger trg_waitlist_entries_counts
    after insert or delete or update of status
    on waitlist_entries
    for each row
execute function waitlist_entries_counts();

-- Invariant (RULE-02): nobody is booked and waiting for the same class. Neither side can reach the other state by an
-- update (the guards above), so the inserts are where it is checked. The class lock keeps two of them from passing
-- each other (ADR-001 §1).
create or replace function waitlist_entries_no_confirmed() returns trigger
    language plpgsql
as
$$
begin
    if exists (select 1 from bookings
               where class_id = new.class_id and customer_id = new.customer_id and status = 'CONFIRMED') then
        raise exception 'a booked customer does not wait for the same class' using errcode = 'SB003';
    end if;
    return new;
end;
$$;

create or replace trigger trg_waitlist_entries_no_confirmed
    before insert
    on waitlist_entries
    for each row
execute function waitlist_entries_no_confirmed();

create or replace function bookings_no_waiting() returns trigger
    language plpgsql
as
$$
begin
    if exists (select 1 from waitlist_entries
               where class_id = new.class_id and customer_id = new.customer_id and status = 'WAITING') then
        raise exception 'a waiting customer is not booked on the same class' using errcode = 'SB004';
    end if;
    return new;
end;
$$;

create or replace trigger trg_bookings_no_waiting
    before insert
    on bookings
    for each row
execute function bookings_no_waiting();
