-- A booking made by promotion says which waitlist entry it came from (FR-44). Additive: a nullable column; the
-- existing rows were not made by promotion, so the check holds for them.
alter table bookings add column promoted_from_entry_id uuid;

alter table bookings
    add constraint fk_bookings_promoted_from_entry_id foreign key (promoted_from_entry_id)
        references waitlist_entries (id) on delete restrict,
    add constraint ck_bookings_promotion_pair check ((source = 'PROMOTION') = (promoted_from_entry_id is not null));

-- Serves: the foreign key; one booking per promoted entry.
create unique index uq_bookings_promoted_from_entry_id on bookings (promoted_from_entry_id)
    where promoted_from_entry_id is not null;
