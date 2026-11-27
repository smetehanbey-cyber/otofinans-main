-- A tab keeps a short-lived bearer token; the personnel PIN stays on the server after login.
create table public.showcase_sessions (
  token uuid primary key default gen_random_uuid(),
  person_id bigint not null references public.authorized_persons(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '8 hours')
);
alter table public.showcase_sessions enable row level security;
revoke all on public.showcase_sessions from public, anon, authenticated;

create function public.showcase_session_user(session_token uuid)
returns table(id bigint, name text, is_admin boolean)
language sql stable security definer set search_path = '' as $$
  select p.id::bigint, p.name::text, coalesce(p.is_admin, false)
  from public.showcase_sessions s
  join public.authorized_persons p on p.id = s.person_id
  where s.token = session_token and s.expires_at > now()
    and coalesce(p.role, '') not like 'disabled%';
$$;

create function public.open_showcase_session(staff_pin text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  issued uuid;
begin
  perform public.require_showcase_staff(staff_pin);
  delete from public.showcase_sessions where expires_at <= now();
  insert into public.showcase_sessions(person_id)
  select id from public.authorized_persons
  where pin::text = staff_pin and coalesce(role, '') not like 'disabled%'
  returning token into strict issued;
  return issued;
end;
$$;

create function public.close_showcase_session(session_token uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.showcase_sessions where token = session_token;
$$;

create function public.change_showcase_vehicle(
  session_token uuid, operation text, vehicle_key uuid,
  number_value text default null, vehicle_name text default null, image_value text default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.showcase_session_user(session_token)) then
    raise exception 'Active staff session required' using errcode = '42501';
  end if;
  case operation
    when 'add' then
      insert into public.vehicle_showcase (key, listing_number, vehicle, image_url)
      values (vehicle_key, number_value, vehicle_name, image_value);
    when 'edit' then
      update public.vehicle_showcase
      set listing_number = number_value, vehicle = vehicle_name, image_url = image_value
      where key = vehicle_key;
      if not found then
        raise exception 'Listing no longer exists' using errcode = 'P0002';
      end if;
    when 'delete' then
      delete from public.vehicle_showcase where key = vehicle_key;
    else
      raise exception 'Unknown showcase operation' using errcode = '22023';
  end case;
end;
$$;

revoke all on function public.showcase_session_user(uuid), public.open_showcase_session(text),
  public.close_showcase_session(uuid), public.change_showcase_vehicle(uuid,text,uuid,text,text,text) from public;
revoke all on function public.showcase_session_user(uuid), public.open_showcase_session(text),
  public.close_showcase_session(uuid), public.change_showcase_vehicle(uuid,text,uuid,text,text,text) from anon, authenticated;
