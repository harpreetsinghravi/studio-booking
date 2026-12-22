-- G8 data volume: 10,000 customers and 200 staff, so list, sort and lookup queries run against realistic table sizes.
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

analyze accounts;
