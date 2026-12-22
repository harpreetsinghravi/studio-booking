-- LOCAL DEVELOPMENT ONLY (see R__seed_local_staff.sql, which Flyway runs first: repeatable migrations run in the
-- order of their descriptions). Fictional classes on dates relative to the day the database is first seeded, so
-- there is always something on the schedule. Nothing is added if any class exists.
insert into classes (id, title, description, start_at, duration_minutes, teacher_id, capacity, price_usd, status,
                     identity_retained_until, created_by, updated_by)
select uuidv7(), c.title, c.description,
       s.local_start at time zone 'America/New_York',
       c.minutes, t.id, c.capacity, c.price, 'SCHEDULED',
       (s.local_start + interval '24 months') at time zone 'America/New_York',
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
from (values
          ('Wheel throwing basics', 'Centre, open and pull your first cylinder on the wheel. Wear old clothes.',
           7, time '18:30', 120, 8, 45.00),
          ('Pinch pots', 'Make small bowls by hand, no wheel needed. All materials are provided.',
           11, time '10:00', 120, 6, null::numeric),
          ('Tile making and glaze tests', 'Press, carve and glaze a set of test tiles to take home after firing.',
           20, time '14:00', 180, 10, 55.50)
     ) as c (title, description, days_ahead, start_time, minutes, capacity, price)
         cross join lateral (select (current_date + c.days_ahead) + c.start_time as local_start) as s
         cross join (select id from accounts where email = 'mira@example.com' and status = 'ACTIVE') as t
where not exists (select 1 from classes);
