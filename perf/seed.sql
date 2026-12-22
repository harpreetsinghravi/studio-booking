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
-- One in twenty is full; the counters are set directly until bookings exist (increment 2b).
insert into classes (id, title, description, start_at, duration_minutes, teacher_id, capacity, price_usd, status,
                     confirmed_count, identity_retained_until, created_by, updated_by)
select md5('perf-class-' || c.g)::uuid,
       format('Perf class %s', c.g),
       repeat('Hand building and wheel work for every level. ', 4),
       s.local_start at time zone 'America/New_York',
       120, t.id, 8, case when c.g % 3 = 0 then null else 45.00 end, 'SCHEDULED',
       case when c.g % 20 = 0 then 8 else c.g % 8 end,
       (s.local_start + interval '24 months') at time zone 'America/New_York',
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
from (select g, case when g <= 1200 then (g - 1) / 10 + 1 else -((g - 1201) / 10 + 1) end as day,
             (g - 1) % 10 as slot
      from generate_series(1, 8000) as g) as c
         cross join lateral (select current_date + c.day + time '09:00' + c.slot * interval '1 hour' as local_start) as s
         join (select id, row_number() over (order by email) - 1 as n
               from accounts where email like 'perf-account-%' and role = 'TEACHER') as t on t.n = c.g % 200
on conflict (id) do nothing;

analyze accounts;
analyze classes;
