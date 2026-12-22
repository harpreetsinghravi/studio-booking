-- Database-enforced account rules (data-model.md "Database-enforced rules", ADR-004). Repeatable: re-run when edited.
-- A customer can never become staff, and staff can never become a customer, by any code path (threat E-1).
create or replace function accounts_role_kind_guard() returns trigger
    language plpgsql
as
$$
begin
    if (old.role = 'CUSTOMER') <> (new.role = 'CUSTOMER') then
        raise exception 'an account cannot change between customer and staff' using errcode = 'SB002';
    end if;
    return new;
end;
$$;

create or replace trigger trg_accounts_role_kind
    before update of role
    on accounts
    for each row
execute function accounts_role_kind_guard();
