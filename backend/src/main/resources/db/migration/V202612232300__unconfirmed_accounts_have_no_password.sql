-- FR-09, FR-12 (CR-2): no credential exists before the mailbox is proven.
alter table accounts drop constraint ck_accounts_password_presence;
update accounts set password_hash = null where status = 'UNCONFIRMED';
alter table accounts add constraint ck_accounts_password_presence check (
    (password_hash is null) = (status in ('UNCONFIRMED', 'INVITED', 'DEACTIVATED')));
