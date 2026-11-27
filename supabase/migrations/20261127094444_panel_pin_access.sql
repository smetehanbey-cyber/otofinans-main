-- The PIN directory must not be readable or writable by visitors or ordinary staff.
alter table public.authorized_persons add column protected_account boolean not null default false;
update public.authorized_persons set protected_account = true where name = 'Mete' and is_admin is true;

create index showcase_sessions_person_id_idx on public.showcase_sessions(person_id);
create index showcase_sessions_expiry_idx on public.showcase_sessions(expires_at);

create function public.panel_admin_id()
returns bigint language sql stable security definer set search_path = '' as $$
  select id from public.showcase_session_user(
    nullif(current_setting('request.headers', true)::jsonb ->> 'x-panel-session', '')::uuid
  ) where is_admin;
$$;
revoke all on function public.panel_admin_id() from public;
grant execute on function public.panel_admin_id() to anon, authenticated;

alter table public.authorized_persons enable row level security;
revoke all on public.authorized_persons from public, anon, authenticated;
grant select, delete on public.authorized_persons to anon, authenticated;
grant insert (name, pin, role, is_admin), update (name, pin, role, is_admin)
  on public.authorized_persons to anon, authenticated;

create policy panel_admin_read on public.authorized_persons for select to anon, authenticated
  using ((select public.panel_admin_id()) is not null);
create policy panel_admin_create on public.authorized_persons for insert to anon, authenticated
  with check ((select public.panel_admin_id()) is not null and not protected_account);
create policy panel_admin_edit on public.authorized_persons for update to anon, authenticated
  using ((select public.panel_admin_id()) is not null and (not protected_account or id = (select public.panel_admin_id())))
  with check (not protected_account or (is_admin is true and coalesce(role,'') not like 'disabled%'));
create policy panel_admin_remove on public.authorized_persons for delete to anon, authenticated
  using ((select public.panel_admin_id()) is not null and not protected_account);

create function public.panel_staff_names(session_token uuid)
returns table(name text) language sql stable security definer set search_path = '' as $$
  select distinct p.name::text from public.authorized_persons p
  where exists (select 1 from public.showcase_session_user(session_token))
  order by 1;
$$;
revoke all on function public.panel_staff_names(uuid) from public;
grant execute on function public.panel_staff_names(uuid) to anon, authenticated;

create function public.end_changed_staff_sessions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.showcase_sessions where person_id = new.id;
  return new;
end;
$$;
revoke all on function public.end_changed_staff_sessions() from public, anon, authenticated;
create trigger end_changed_staff_sessions after update of pin, role, is_admin on public.authorized_persons
for each row when (old.pin is distinct from new.pin or old.role is distinct from new.role or old.is_admin is distinct from new.is_admin)
execute function public.end_changed_staff_sessions();

-- Enable client RPCs once access to PINs is restricted.
grant execute on function public.save_showcase_vehicle(text, uuid, text, text, text) to anon, authenticated;
grant execute on function public.add_showcase_vehicle(text, uuid, text, text, text) to anon, authenticated;
grant execute on function public.delete_showcase_vehicle(text, uuid) to anon, authenticated;
grant execute on function public.showcase_session_user(uuid), public.open_showcase_session(text),
  public.close_showcase_session(uuid), public.change_showcase_vehicle(uuid,text,uuid,text,text,text) to anon, authenticated;
