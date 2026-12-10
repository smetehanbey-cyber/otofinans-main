create schema if not exists market_jobs;
revoke all on schema market_jobs from public, anon, authenticated;
create extension if not exists http with schema market_jobs;
create extension if not exists pg_cron;

create table public.daily_market_quotes (
  singleton boolean primary key default true check (singleton),
  attempted_on date,
  fetched_at timestamptz,
  quotes jsonb
);
insert into public.daily_market_quotes (singleton) values (true);
alter table public.daily_market_quotes enable row level security;
revoke all on public.daily_market_quotes from public, anon, authenticated;
grant select (quotes, fetched_at) on public.daily_market_quotes to anon, authenticated;
create policy "Read published market quotes" on public.daily_market_quotes
  for select to anon, authenticated using (fetched_at is not null);

create function market_jobs.refresh_daily_quotes() returns void
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Istanbul')::date;
  response market_jobs.http_response;
  payload jsonb;
  snapshot jsonb;
begin
  -- Concurrent runs serialize on this row, including across server restarts.
  update public.daily_market_quotes set attempted_on = today
    where singleton and attempted_on is distinct from today;
  if not found then return; end if;

  -- Keep the attempt and the last good snapshot even if the provider fails.
  begin
    perform set_config('http.curlopt_timeout_ms', '8000', true);
    select * into response from market_jobs.http_get('https://finans.truncgil.com/v3/today.json');
    if response.status <> 200 then
      raise exception 'Market provider HTTP %', response.status;
    end if;
    payload := response.content::jsonb;
    select jsonb_object_agg(symbol, payload -> symbol) into snapshot
      from unnest(array['USD', 'EUR', 'GBP']) as currency(symbol)
      where replace(replace(case when strpos(payload->symbol->>'Buying', ',') > 0
              then replace(payload->symbol->>'Buying', '.', '') else payload->symbol->>'Buying' end, ',', '.'), ' ', '')::numeric > 0
        and replace(replace(case when strpos(payload->symbol->>'Selling', ',') > 0
              then replace(payload->symbol->>'Selling', '.', '') else payload->symbol->>'Selling' end, ',', '.'), ' ', '')::numeric > 0;
    if snapshot is null or not snapshot ?& array['USD', 'EUR', 'GBP'] then
      raise exception 'Incomplete market quotes';
    end if;
    update public.daily_market_quotes set quotes = snapshot, fetched_at = clock_timestamp()
      where singleton;
  exception when others then
    raise warning 'Daily market refresh failed: %', sqlerrm;
  end;
end;
$$;
revoke all on function market_jobs.refresh_daily_quotes() from public, anon, authenticated;
-- 07:00 UTC is 10:00 in Istanbul.
select cron.schedule('otofinans-daily-market-quotes', '0 7 * * *',
                     'select market_jobs.refresh_daily_quotes()');
