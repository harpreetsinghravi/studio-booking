-- G8 data volume: 10,000 users so list/search queries run against realistic table sizes.
-- Idempotent (skips if already seeded). The hash is a deliberately invalid placeholder: nobody can sign in as these users.
insert into users (id, email, display_name, password_hash, created_at, updated_at)
select uuidv7(),
       format('perf-user-%s@example.com', g),
       format('%s %s', (array['Ada','Grace','Alan','Edsger','Barbara','Donald','Frances','Ken','Margaret','Tim'])[1 + g % 10],
                       (array['Lovelace','Hopper','Turing','Dijkstra','Liskov','Knuth','Allen','Thompson','Hamilton','Lee'])[1 + (g / 10) % 10]),
       '{noop}!disabled-perf-seed',
       now() - make_interval(mins => g),
       now() - make_interval(mins => g)
from generate_series(1, 10000) as g
on conflict (email) do nothing;

insert into user_roles (user_id, role)
select id, 'USER' from users where email like 'perf-user-%' on conflict do nothing;

analyze users;
analyze user_roles;
