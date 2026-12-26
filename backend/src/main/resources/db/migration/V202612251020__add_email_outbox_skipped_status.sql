-- SKIPPED: an email that stopped being true before it could be sent (the class or the booking was cancelled, or the
-- class started). Finished, never sent, not a failure; last_error holds the reason. Both checks only widen.
alter table email_outbox
    drop constraint ck_email_outbox_status,
    add constraint ck_email_outbox_status check (status in ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
    drop constraint ck_email_outbox_finished,
    add constraint ck_email_outbox_finished
        check ((status in ('SENT', 'FAILED', 'SKIPPED')) = (finished_at is not null));
