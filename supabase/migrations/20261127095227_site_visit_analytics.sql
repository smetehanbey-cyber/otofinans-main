create schema site_analytics;
revoke all on schema site_analytics from public, anon, authenticated;

create table site_analytics.settings (
  singleton boolean primary key default true check (singleton),
  secret bytea not null default extensions.gen_random_bytes(32),
  started_at timestamptz not null default now(),
  last_cleanup date
);
insert into site_analytics.settings (singleton) values (true);

-- Short-lived keys deduplicate visits. Long-term reporting uses only bucket totals.
create table site_analytics.seen (
  grain text not null check (grain in ('day','month')),
  period_start date not null,
  fingerprint bytea not null,
  primary key (grain, period_start, fingerprint)
);
create table site_analytics.buckets (
  grain text not null check (grain in ('day','month')),
  period_start date not null,
  slot smallint not null,
  visitors bigint not null,
  primary key (grain, period_start, slot)
);
revoke all on all tables in schema site_analytics from public, anon, authenticated;

create function site_analytics.count_visit(ip inet, local_time timestamp) returns void
language plpgsql volatile set search_path = '' as $$
declare
  today date := local_time::date;
  month_start date := date_trunc('month', local_time)::date;
  secret_key bytea;
begin
  select secret into strict secret_key from site_analytics.settings where singleton;
  with first_visits as (
    insert into site_analytics.seen(grain, period_start, fingerprint)
    select g, p, extensions.hmac(convert_to(g || ':' || to_char(p,'YYYYMMDD') || ':' || host(ip),'UTF8'), secret_key, 'sha256')
    from (values ('day', today), ('month', month_start)) as period(g,p)
    order by g
    on conflict do nothing
    returning grain, period_start
  )
  insert into site_analytics.buckets as b(grain, period_start, slot, visitors)
  select grain, period_start, case grain when 'day' then extract(hour from local_time) else extract(day from local_time) end, 1
  from first_visits order by grain
  on conflict (grain, period_start, slot) do update set visitors = b.visitors + 1;

  update site_analytics.settings set last_cleanup = today where singleton and (last_cleanup is null or last_cleanup < today);
  if found then
    delete from site_analytics.seen where (grain='day' and period_start < today - 1)
      or (grain='month' and period_start < month_start);
  end if;
end;
$$;

revoke all on function site_analytics.count_visit(inet,timestamp) from public, anon, authenticated;

create function public.record_site_visit() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  headers jsonb := current_setting('request.headers', true)::jsonb;
  address text := headers ->> 'cf-connecting-ip';
  ip inet;
begin
  if coalesce(headers ->> 'origin', '') not in ('https://otofinansglobal.com','https://www.otofinansglobal.com') then
    return;
  end if;
  -- The hosted gateway supplies this single address; callers pass no IP or timestamp.
  if address is null or position('/' in address) > 0 or not pg_input_is_valid(address,'inet') then
    raise exception 'Visitor address unavailable' using errcode = '22023';
  end if;
  ip := address::inet;
  if ip <<= '::ffff:0:0/96'::inet then
    ip := '0.0.0.0'::inet + (ip - '::ffff:0:0'::inet);
  end if;
  perform site_analytics.count_visit(ip, statement_timestamp() at time zone 'Europe/Istanbul');
end;
$$;

create function public.site_visit_report(session_token uuid, period_type text)
returns table(period_start date, visitors bigint, opening bigint, highest bigint, lowest bigint, closing bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  local_now timestamp := statement_timestamp() at time zone 'Europe/Istanbul';
  first_time timestamp;
  step_size interval;
  slot_size interval;
begin
  if not exists(select 1 from public.showcase_session_user(session_token)) then
    raise exception 'Active panel session required' using errcode='42501';
  end if;
  if period_type is null or period_type not in ('day','month') then
    raise exception 'Invalid period' using errcode='22023';
  end if;
  select started_at at time zone 'Europe/Istanbul' into strict first_time from site_analytics.settings where singleton;
  step_size := case period_type when 'day' then interval '1 day' else interval '1 month' end;
  slot_size := case period_type when 'day' then interval '1 hour' else interval '1 day' end;
  return query
    with periods as (
      select generate_series(greatest(date_trunc(period_type, first_time),
        date_trunc(period_type, local_now) - step_size * (case period_type when 'day' then 29 else 11 end)),
        date_trunc(period_type, local_now), step_size) as start_at
    ), samples as (
      select p.start_at, s.at, coalesce(b.visitors,0) as n
      from periods p
      cross join lateral generate_series(greatest(p.start_at, date_trunc(case period_type when 'day' then 'hour' else 'day' end, first_time)),
        least(local_now, p.start_at + step_size - slot_size), slot_size) as s(at)
      left join site_analytics.buckets b on b.grain=period_type and b.period_start=p.start_at::date and
        b.slot=case period_type when 'day' then extract(hour from s.at) else extract(day from s.at) end
    )
    select start_at::date, sum(n)::bigint, (array_agg(n order by at))[1], max(n), min(n), (array_agg(n order by at desc))[1]
    from samples group by start_at order by start_at;
end;
$$;

revoke all on function public.record_site_visit(), public.site_visit_report(uuid,text) from public, anon, authenticated;
grant execute on function public.record_site_visit(), public.site_visit_report(uuid,text) to anon, authenticated;
