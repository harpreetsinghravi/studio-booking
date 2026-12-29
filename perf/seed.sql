-- G8 data volume: 10,000 customers, 200 staff and 8,000 classes, so list, sort and lookup queries run against realistic table sizes.
-- Each increment that adds a table grows this file (dev-plan.md). Idempotent (skips rows already seeded).
-- No ADMIN is seeded, and the hash is {bcrypt} with a body that is not a bcrypt hash, so no password matches it:
-- nobody can sign in as these accounts.
insert into accounts (id, role, status, name, email, password_hash, adult_confirmed_at, email_confirmed_at,
                      created_at, updated_at, created_by, updated_by)
select uuidv7(),
       case when g <= 10000 then 'CUSTOMER' else 'TEACHER' end,
       'ACTIVE',
       format('%s %s', (array['Ada','Grace','Alan','Edsger','Barbara','Donald','Frances','Ken','Margaret','Tim'])[1 + g % 10],
                       (array['Lovelace','Hopper','Turing','Dijkstra','Liskov','Knuth','Allen','Thompson','Hamilton','Lee'])[1 + (g / 10) % 10]),
       format('perf-account-%s@example.com', g),
       '{bcrypt}!disabled-perf-seed',
       case when g <= 10000 then now() end,
       case when g <= 10000 then now() end,
       now() - make_interval(mins => g),
       now() - make_interval(mins => g),
       '00000000-0000-0000-0000-000000000000',
       '00000000-0000-0000-0000-000000000000'
from generate_series(1, 10200) as g
on conflict (email) do nothing;

-- 8,000 classes (NFR-01 "10x volumes"): 1,200 upcoming, ten a day from tomorrow, and 6,800 in the past, so the
-- schedule and FR-78 queries have to use their indexes. Ids follow from the number, so a second run adds nothing.
-- Their seats are real bookings (below): the triggers make the counters from them.
insert into classes (id, title, description, start_at, duration_minutes, teacher_id, capacity, price_usd, status,
                     identity_retained_until, created_by, updated_by)
select md5('perf-class-' || c.g)::uuid,
       format('Perf class %s', c.g),
       repeat('Hand building and wheel work for every level. ', 4),
       s.local_start at time zone 'America/New_York',
       120, t.id, 8, case when c.g % 3 = 0 then null else 45.00 end, 'SCHEDULED',
       (s.local_start + interval '24 months') at time zone 'America/New_York',
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
from (select g, case when g <= 1200 then (g - 1) / 10 + 1 else -((g - 1201) / 10 + 1) end as day,
             (g - 1) % 10 as slot
      from generate_series(1, 8000) as g) as c
         cross join lateral (select current_date + c.day + time '09:00' + c.slot * interval '1 hour' as local_start) as s
         join (select id, row_number() over (order by email) - 1 as n
               from accounts where email like 'perf-account-%' and role = 'TEACHER') as t on t.n = c.g % 200
on conflict (id) do nothing;

-- About 30,000 bookings: 0 to 7 seats a class, and one class in twenty full (8 of 8). Customers follow from the
-- class number, so ids and pairs are the same on a second run and nothing is added.
insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by, created_by, updated_by)
select md5('perf-booking-' || c.g || '-' || k.n)::uuid,
       cl.id, a.id, 'CONFIRMED', 'SELF',
       least(now(), cl.start_at - interval '7 days'),
       cl.start_at - interval '24 hours',
       a.id, a.id
from generate_series(1, 8000) as c(g)
         join classes cl on cl.id = md5('perf-class-' || c.g)::uuid
         cross join lateral generate_series(1, case when c.g % 20 = 0 then 8 else c.g % 8 end) as k(n)
         join accounts a on a.email = format('perf-account-%s@example.com', (c.g * 8 + k.n) % 10000 + 1)
on conflict do nothing;

-- Closure records (increment 4a): 30 days of closed accounts, all of them in the closure log already.
insert into account_closures (id, account_id, closed_at, reason, exported_at)
select md5('perf-closure-' || g)::uuid, md5('perf-closed-account-' || g)::uuid,
       now() - make_interval(hours => g), 'CUSTOMER', now() - make_interval(hours => g)
from generate_series(1, 500) as g
on conflict do nothing;

-- Waitlist places (increment 3a): four on every full class. On upcoming classes they are Waiting; on past ones the
-- cut-off has ended them. The customers are other ones than those booked.
insert into waitlist_entries (id, class_id, customer_id, status, source, joined_at, created_by, updated_by)
select md5('perf-entry-' || c.g || '-' || k.n)::uuid, cl.id, a.id, 'WAITING', 'SELF',
       least(now(), cl.start_at - interval '5 days'), a.id, a.id
from generate_series(20, 8000, 20) as c(g)
         join classes cl on cl.id = md5('perf-class-' || c.g)::uuid
         cross join generate_series(1, 4) as k(n)
         join accounts a on a.email = format('perf-account-%s@example.com', (c.g * 8 + k.n + 5000) % 10000 + 1)
on conflict do nothing;

update waitlist_entries w
set status = 'NOT_PROMOTED', ended_at = c.start_at - interval '2 hours', ended_by = '00000000-0000-0000-0000-000000000000'
from classes c
where c.id = w.class_id and w.status = 'WAITING' and c.start_at < now();

-- Attendance (increment 3c): every seat of a past class is marked, one in ten as not come.
insert into attendance_marks (id, booking_id, value, first_marked_at, first_marked_by, created_by, updated_by)
select md5('perf-mark-' || b.id)::uuid, b.id,
       case when hashtext(b.id::text) % 10 = 0 then 'NO_SHOW' else 'ATTENDED' end,
       c.start_at, c.teacher_id, c.teacher_id, c.teacher_id
from bookings b
         join classes c on c.id = b.class_id
where c.start_at < now() and b.status = 'CONFIRMED'
on conflict do nothing;

-- What the daily run (increment 4b) has to do, within its limits per run: 100 classes past their 24 months,
insert into classes (id, title, description, start_at, duration_minutes, teacher_id, capacity, price_usd, status,
                     identity_retained_until, created_by, updated_by)
select md5('perf-old-class-' || g)::uuid, format('Perf old class %s', g),
       'Hand building and wheel work for every level.', s.start_at, 120, t.id, 8, 45.00, 'SCHEDULED',
       s.start_at + interval '24 months',
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
from generate_series(1, 100) as g
         cross join lateral (select now() - interval '25 months' - g * interval '1 hour' as start_at) as s
         join (select id, row_number() over (order by email) - 1 as n
               from accounts where email like 'perf-account-%' and role = 'TEACHER') as t on t.n = g % 200
on conflict (id) do nothing;

insert into bookings (id, class_id, customer_id, status, source, booked_at, cancel_by, created_by, updated_by)
select md5('perf-old-booking-' || g || '-' || k.n)::uuid, cl.id, a.id, 'CONFIRMED', 'SELF',
       cl.start_at - interval '7 days', cl.start_at - interval '24 hours', a.id, a.id
from generate_series(1, 100) as g
         join classes cl on cl.id = md5('perf-old-class-' || g)::uuid
         cross join generate_series(1, 6) as k(n)
         join accounts a on a.email = format('perf-account-%s@example.com', (g * 8 + k.n) % 10000 + 1)
on conflict do nothing;

-- customers at their deadlines: more to warn (120) and to close (250) than one run takes (50 and 200), as after a
-- launch or an import, so that the backlog shows; 500 a month away from a warning; 200 sign-ups past their 7 days and
-- 100 within them,
insert into accounts (id, role, status, name, email, password_hash, adult_confirmed_at, email_confirmed_at,
                      inactivity_warned_at, deletion_due_at, created_by, updated_by)
select md5('perf-' || p.kind || '-' || g)::uuid, 'CUSTOMER', p.status, 'Perf Customer',
       format('perf-%s-%s@example.com', p.kind, g),
       case when p.status = 'ACTIVE' then '{bcrypt}!disabled-perf-seed' end,
       now() - p.age,
       case when p.status = 'ACTIVE' then now() - p.age end,
       case when p.kind = 'due' then now() - interval '31 days' end,
       case when p.kind = 'due' then now() - interval '1 day' end,
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
from (values ('warnable', 'ACTIVE', interval '23 months 1 day', 120),
             ('due', 'ACTIVE', interval '24 months 1 day', 250),
             ('near', 'ACTIVE', interval '22 months', 500),
             ('lapsed', 'UNCONFIRMED', interval '8 days', 200),
             ('signup', 'UNCONFIRMED', interval '2 days', 100)) as p(kind, status, age, many)
         cross join lateral generate_series(1, p.many) as g
on conflict do nothing;

-- and 20,000 finished emails older than 30 days with 2,000 newer ones, and 1,000 long-expired links.
insert into email_outbox (id, template, recipient_email, payload, status, next_attempt_at, finished_at, sent_at)
select md5('perf-mail-' || g)::uuid, 'BOOKING_CONFIRMED', format('perf-account-%s@example.com', g % 10000 + 1),
       '{"name": "Perf Customer"}', 'SENT', s.at, s.at, s.at
from generate_series(1, 22000) as g
         cross join lateral (select now() - case when g <= 20000 then interval '31 days' else interval '1 day' end
                                        - (g % 500) * interval '1 minute' as at) as s
on conflict do nothing;

insert into account_tokens (id, account_id, purpose, token_hash, expires_at, created_at)
select md5('perf-token-' || g)::uuid, a.id, 'RESET_PASSWORD', sha256(('perf-token-' || g)::bytea),
       now() - interval '40 days', now() - interval '41 days'
from generate_series(1, 1000) as g
         join accounts a on a.email = format('perf-account-%s@example.com', g)
on conflict do nothing;

analyze account_closures;
analyze accounts;
analyze classes;
analyze bookings;
analyze waitlist_entries;
analyze attendance_marks;
analyze email_outbox;
analyze account_tokens;
