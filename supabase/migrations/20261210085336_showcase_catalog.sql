alter table public.vehicle_showcase
  add column image_revision uuid not null default gen_random_uuid(),
  add column thumbnail text check (
    thumbnail ~ '^/assets/vehicle-thumbnails/[0-9a-f]{32}\.webp$'
    or (length(thumbnail) <= 650000 and thumbnail ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$')
  );

-- Only publish card metadata to Realtime. Image blobs stay in the original table.
create table public.showcase_catalog (
  key uuid primary key references public.vehicle_showcase(key) on delete cascade,
  listing_number text not null, vehicle text not null, created_at timestamptz not null,
  image_revision uuid not null, original_path text, thumbnail_path text
);
alter table public.showcase_catalog enable row level security;
revoke all on public.showcase_catalog from public, anon, authenticated;
grant select on public.showcase_catalog to anon, authenticated;
create policy "Read showcase cards" on public.showcase_catalog for select using (true);
create index showcase_catalog_newest on public.showcase_catalog(created_at desc, key);

create function public.revise_showcase_photo() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.image_url is distinct from old.image_url then
    new.thumbnail := null;
    new.image_revision := gen_random_uuid();
  elsif new.thumbnail is distinct from old.thumbnail then
    new.image_revision := gen_random_uuid();
  end if;
  return new;
end;
$$;
create trigger revise_showcase_photo before update of image_url, thumbnail on public.vehicle_showcase
for each row execute function public.revise_showcase_photo();

create function public.sync_showcase_card() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.showcase_catalog(key, listing_number, vehicle, created_at, image_revision, original_path, thumbnail_path)
  values (new.key, new.listing_number, new.vehicle, new.created_at, new.image_revision,
    case when left(new.image_url,1)='/' then new.image_url end,
    case when left(new.thumbnail,1)='/' then new.thumbnail end)
  on conflict (key) do update set listing_number=excluded.listing_number, vehicle=excluded.vehicle,
    created_at=excluded.created_at, image_revision=excluded.image_revision,
    original_path=excluded.original_path, thumbnail_path=excluded.thumbnail_path;
  return null;
end;
$$;
create trigger sync_showcase_card after insert or update on public.vehicle_showcase
for each row execute function public.sync_showcase_card();

insert into public.showcase_catalog
select key, listing_number, vehicle, created_at, image_revision,
       case when left(image_url,1)='/' then image_url end, null
from public.vehicle_showcase;
alter publication supabase_realtime add table public.showcase_catalog;

create function public.save_showcase_card(session_token uuid, operation text, vehicle_key uuid,
  number_value text, vehicle_name text, image_value text default null, preview_value text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.showcase_session_user(session_token)) then
    raise exception 'Active staff session required' using errcode='42501';
  end if;
  if operation not in ('edit','add') or operation is null then
    raise exception 'Invalid save operation' using errcode='22023';
  end if;
  if image_value is null and operation='edit' then
    update public.vehicle_showcase set listing_number=number_value, vehicle=vehicle_name where key=vehicle_key;
    if not found then raise exception 'Listing no longer exists' using errcode='P0002'; end if;
  else
    if preview_value is null or preview_value not like 'data:image/%' then
      raise exception 'Image preview required' using errcode='22023';
    end if;
    perform public.change_showcase_vehicle(session_token,operation,vehicle_key,number_value,vehicle_name,image_value);
    update public.vehicle_showcase set thumbnail=preview_value where key=vehicle_key;
  end if;
end;
$$;
revoke all on function public.save_showcase_card(uuid,text,uuid,text,text,text,text) from public;
grant execute on function public.save_showcase_card(uuid,text,uuid,text,text,text,text) to anon, authenticated;
revoke all on function public.sync_showcase_card(), public.revise_showcase_photo() from public, anon, authenticated;

-- Match exact original content so concurrent edits cannot receive an obsolete preview.
update public.vehicle_showcase
set thumbnail = '/assets/vehicle-thumbnails/' || md5(image_url) || '.webp'
where thumbnail is null and md5(image_url) in (
  '17d61526f931ca30d9bd63ed49f47f3a',
  '1d5d99d7f285bf27e2e46b988e76f64a',
  '1d717c741c3ea2fb12dda6ee24c56223',
  '250b91e9b401bb873f12f06e7b845af8',
  '27565639c6b615d5405f22f3ea5d52e9',
  '30c57280dfc3ac5ca51e45754a09f007',
  '313f7e480360772ffd80c5312a082561',
  '3b3fd4fc7ef203d0ceb0e6fb1a5014db',
  '41014b281137a97cfd64c15184ca6417',
  '56582a4e489b291ed9e9a7b5b223e8c1',
  '5ca5190b7a70b955b0f5f3f40d3c52db',
  '66d5ee32e5498886363addd0e4e85617',
  '67f64110ce15783cb98a20ef43d05f2c',
  '6adaba62c91c28ed52afe27d0c8b88bb',
  '765e7492412ab93a6a1ed2dd23592b3c',
  '820b1b22a784ce233acdb78095c8ba43',
  '95b5b8749933e69b606ec98c997d1724',
  '9703ec90297a4d9b4ec739f7f8384306',
  '9fba3bec03aac2f69e9cdb8e59fd3509',
  'ba3f1d3267a4023c70cbdbbfae673e40',
  'c4d6dc4a39330ae89c654b081eb9e372',
  'cd547419bd19fb4902df7e974da7cf9d',
  'e55ebf0f51d3b5991db20eb4ecd5f4fc',
  'e786880c486d0b0f79893a884ea1f4b2',
  'e9b18bc24c17f6af912df752cf5bdfb8'
);
