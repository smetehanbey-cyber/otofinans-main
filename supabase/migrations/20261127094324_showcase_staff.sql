-- Store the original five cards alongside uploaded listings so deletions persist.
alter table public.vehicle_showcase add column original_position smallint;

insert into public.vehicle_showcase (key, listing_number, vehicle, image_url, original_position)
select ('00000000-0000-4000-8000-' || lpad(number, 12, '0'))::uuid,
       number, name, '/assets/vehicle-listings/' || number || '.jpg', position
from (values
  ('1339223539', '2011 Volkswagen Touareg', 1),
  ('1345559403', '2011 BMW X5', 2),
  ('1350947810', '2021 Fiat Egea', 3),
  ('1350995573', '2015 Volkswagen Polo', 4),
  ('1351066847', '2016 Peugeot 3008', 5)
) as original(number, name, position)
on conflict (key) do update set original_position = excluded.original_position;

create function public.require_showcase_staff(staff_pin text)
returns void language plpgsql set search_path = '' as $$
begin
  if staff_pin is null or staff_pin !~ '^[0-9]{6}$' or not exists (
    select 1 from public.authorized_persons
    where pin::text = staff_pin and coalesce(role, '') not like 'disabled%'
  ) then
    raise exception 'Active staff PIN required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.require_showcase_staff(text) from public, anon, authenticated;

create function public.add_showcase_vehicle(
  staff_pin text, vehicle_key uuid, number_value text, vehicle_name text, image_value text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_showcase_staff(staff_pin);
  insert into public.vehicle_showcase (key, listing_number, vehicle, image_url)
  values (vehicle_key, number_value, vehicle_name, image_value);
end;
$$;

create function public.delete_showcase_vehicle(staff_pin text, vehicle_key uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_showcase_staff(staff_pin);
  delete from public.vehicle_showcase where key = vehicle_key;
end;
$$;

revoke all on function public.add_showcase_vehicle(text, uuid, text, text, text) from public;
revoke all on function public.delete_showcase_vehicle(text, uuid) from public;
revoke all on function public.add_showcase_vehicle(text, uuid, text, text, text) from anon, authenticated;
revoke all on function public.delete_showcase_vehicle(text, uuid) from anon, authenticated;
