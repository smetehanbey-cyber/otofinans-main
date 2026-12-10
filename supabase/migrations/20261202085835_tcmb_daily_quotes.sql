create or replace function market_jobs.refresh_daily_quotes() returns void
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Istanbul')::date;
  response market_jobs.http_response;
  bulletin xml;
  bulletin_day date;
  previous jsonb;
  snapshot jsonb;
begin
  update public.daily_market_quotes set attempted_on = today
    where singleton and attempted_on is distinct from today returning quotes into previous;
  if not found then return; end if;

  begin
    perform market_jobs.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '10000');
    perform market_jobs.http_set_curlopt('CURLOPT_TIMEOUT_MS', '15000');
    select * into response from market_jobs.http_get('https://www.tcmb.gov.tr/kurlar/today.xml');
    if response.status <> 200 then raise exception 'TCMB HTTP %', response.status; end if;
    bulletin := xmlparse(document response.content);
    select to_date(publication_date, 'MM/DD/YYYY') into strict bulletin_day from xmltable('/Tarih_Date' passing bulletin
      columns publication_date text path '@Date') b;
    select jsonb_object_agg(symbol, jsonb_build_object(
      'Buying', buying, 'Selling', selling, 'Date', bulletin_day,
      'Change', case when previous->symbol->>'Date' = bulletin_day::text
                     then (previous->symbol->>'Change')::numeric
                     when previous->symbol->>'Date' < bulletin_day::text
                     then round(100 * (selling / (previous->symbol->>'Selling')::numeric - 1), 3) end
    )) into snapshot
    from xmltable('/Tarih_Date/Currency' passing bulletin columns
      symbol text path '@CurrencyCode', buying numeric path 'ForexBuying/text()',
      selling numeric path 'ForexSelling/text()') q
    where symbol in ('USD','EUR','GBP') and buying > 0 and selling > 0;
    if bulletin_day is null or snapshot is null or not snapshot ?& array['USD','EUR','GBP'] then
      raise exception 'Incomplete TCMB bulletin';
    end if;
    update public.daily_market_quotes set quotes = snapshot, fetched_at = clock_timestamp()
      where singleton;
  exception when others then
    raise warning 'Daily market refresh failed: %', sqlerrm;
  end;
end;
$$;
-- 16:00 Istanbul, after the publication of the indicative rates.
select cron.schedule('otofinans-daily-market-quotes', '0 13 * * *',
                     'select market_jobs.refresh_daily_quotes()');
-- Initialize an empty installation from the new provider once.
update public.daily_market_quotes set attempted_on = null where fetched_at is null;
select market_jobs.refresh_daily_quotes();
