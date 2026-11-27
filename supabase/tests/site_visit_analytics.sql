-- Run with a migration-owner connection against the installed OtoFinans schema.
-- Fixtures and sessions are rolled back, including on a failed assertion.
begin;
do $$
declare
  addr inet := '192.0.2.19';
  previous_month date := (date_trunc('month', statement_timestamp() at time zone 'Europe/Istanbul') - interval '1 month')::date;
  next_month date := (previous_month + interval '1 month')::date;
  token uuid;
  sample record;
  member record;
  before_day bigint;
  today date := (statement_timestamp() at time zone 'Europe/Istanbul')::date;
begin
  -- Isolate the comparison period, even when running against a populated database.
  delete from site_analytics.seen where period_start in (previous_month, previous_month + 1, next_month);
  delete from site_analytics.buckets where period_start in (previous_month, previous_month + 1, next_month);
  update site_analytics.settings set started_at = previous_month::timestamp at time zone 'Europe/Istanbul';
  perform site_analytics.count_visit(addr,previous_month + time '00:01');
  perform site_analytics.count_visit(addr,previous_month + time '01:15');
  perform site_analytics.count_visit('2001:db8::2',previous_month + time '23:15');
  perform site_analytics.count_visit(addr,previous_month + 1 + time '23:59');
  perform site_analytics.count_visit(addr,next_month + time '00:00');
  if (select sum(visitors) from site_analytics.buckets where grain='month' and period_start=previous_month) is distinct from 2
    or (select sum(visitors) from site_analytics.buckets where grain='day' and period_start=previous_month + 1) is distinct from 1
    or (select sum(visitors) from site_analytics.buckets where grain='month' and period_start=next_month) is distinct from 1 then
    raise exception 'Day/month deduplication failed';
  end if;

  select coalesce(sum(visitors),0) into before_day from site_analytics.buckets where grain='day' and period_start=today;
  perform set_config('request.headers','{"origin":"https://otofinansglobal.com","cf-connecting-ip":"192.0.2.73"}',true);
  perform public.record_site_visit();
  perform public.record_site_visit();
  perform set_config('request.headers','{"origin":"https://otofinansglobal.com","cf-connecting-ip":"::ffff:192.0.2.73"}',true);
  perform public.record_site_visit();
  if (select sum(visitors) from site_analytics.buckets where grain='day' and period_start=today) <> before_day + 1 then
    raise exception 'Refresh or equivalent IP was counted twice';
  end if;

  for member in (select distinct on (is_admin) id from public.authorized_persons where coalesce(role,'') not like 'disabled%' order by is_admin, id) loop
    insert into public.showcase_sessions(person_id) values (member.id) returning showcase_sessions.token into token;
    select * into strict sample from public.site_visit_report(token,'month') where period_start=previous_month;
    if (sample.visitors,sample.opening,sample.highest,sample.lowest,sample.closing) is distinct from
      (2::bigint,2::bigint,2::bigint,0::bigint,0::bigint) then raise exception 'Monthly candle incorrect'; end if;
    select * into strict sample from public.site_visit_report(token,'day') where period_start=today;
    if sample.visitors <> before_day + 1 then raise exception 'Daily report incorrect'; end if;
    perform public.close_showcase_session(token);
    begin
      perform public.site_visit_report(token,'day');
      raise exception 'Closed session accepted';
    exception when insufficient_privilege then null; end;
  end loop;
end;
$$;
set local role anon;
do $$
begin
  begin
    perform public.site_visit_report(null,'day');
    raise exception 'Visitor report access accepted';
  exception when insufficient_privilege then null; end;
  if has_schema_privilege(current_user,'site_analytics','usage') then raise exception 'Private schema exposed'; end if;
end;
$$;
rollback;
