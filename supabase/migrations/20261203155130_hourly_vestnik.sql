begin;
alter table mayak_private.vestnik_settings add column monitor_enabled boolean not null default false;
create table mayak_private.vestnik_monitor_runs(
 slot timestamptz not null, preview boolean not null default false, state text not null,
 lease uuid, started_at timestamptz not null default now(), attempts int not null default 0,
 finished_at timestamptz, report jsonb, message_id bigint references public.mayak_messages(id),
 primary key(slot,preview),check(state in ('building','quiet','published','preview','failed'))
);
create table mayak_private.vestnik_seen(
 id text primary key,fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 checked_at timestamptz not null default now()
);
create table mayak_private.vestnik_notices(
 revision text primary key check(revision ~ '^[a-f0-9]{64}$'),
 event_key text not null check(event_key ~ '^[a-f0-9]{64}$'),payload jsonb not null,
 sent_at timestamptz not null default now(),message_id bigint not null references public.mayak_messages(id)
);
create index vestnik_notices_recent on mayak_private.vestnik_notices(sent_at desc);
create index vestnik_seen_age on mayak_private.vestnik_seen(checked_at);
alter table mayak_private.vestnik_monitor_runs enable row level security;
alter table mayak_private.vestnik_seen enable row level security;
alter table mayak_private.vestnik_notices enable row level security;
revoke all on mayak_private.vestnik_monitor_runs,mayak_private.vestnik_seen,mayak_private.vestnik_notices from public,anon,authenticated;

create function mayak_private.vestnik_remember(p_selected jsonb,p_message bigint) returns void
 language plpgsql security definer set search_path='' as $$
declare x jsonb;
begin
 for x in select value from jsonb_array_elements(coalesce(p_selected,'[]')) limit 3 loop
  if x->>'revision' ~ '^[a-f0-9]{64}$' and x->>'event_key' ~ '^[a-f0-9]{64}$' then
   insert into mayak_private.vestnik_notices(revision,event_key,payload,message_id)
    values(x->>'revision',x->>'event_key',x,p_message) on conflict(revision) do nothing;
  end if;
 end loop;
end$$;

create function mayak_private.vestnik_monitor_claim(p_hash text,p_preview boolean default false) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s mayak_private.vestnik_settings;r mayak_private.vestnik_monitor_runs;
 v_slot timestamptz:=date_trunc('hour',now());l uuid:=gen_random_uuid();
begin
 select * into s from mayak_private.vestnik_settings where singleton for update;
 if p_hash is null or p_hash<>s.token_hash then raise exception 'Unauthorized' using errcode='28000';end if;
 if not p_preview and (not s.enabled or not s.monitor_enabled) then return null;end if;
 select * into r from mayak_private.vestnik_monitor_runs x where x.slot=v_slot and preview=p_preview for update;
 if found and (r.state in ('quiet','published','preview') or r.attempts>=3 or
  r.state='building' and r.started_at>now()-interval '3 minutes') then return null;end if;
 insert into mayak_private.vestnik_monitor_runs as runs(slot,preview,state,lease,attempts) values(v_slot,p_preview,'building',l,1)
 on conflict on constraint vestnik_monitor_runs_pkey do update set state='building',lease=l,started_at=now(),attempts=runs.attempts+1;
 return jsonb_build_object('slot',v_slot,'day',(now() at time zone 'Europe/Astrakhan')::date,'lease',l,
  'documents',(select coalesce(jsonb_agg(payload),'[]') from mayak_private.vestnik_documents where fetched_at>now()-interval '60 days'),
  'seen',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'fingerprint',fingerprint)),'[]') from mayak_private.vestnik_seen where checked_at>now()-interval '90 days'),
  'history',(select coalesce(jsonb_agg(payload||jsonb_build_object('sent_at',sent_at)),'[]') from
   (select payload,sent_at from mayak_private.vestnik_notices where sent_at>now()-interval '14 days' order by sent_at desc limit 100) h));
end$$;

create function mayak_private.vestnik_monitor_finish(p_hash text,p_slot timestamptz,p_preview boolean,p_lease uuid,p_result jsonb) returns boolean
 language plpgsql security definer set search_path='' as $$
declare r mayak_private.vestnik_monitor_runs;s mayak_private.vestnik_settings;x jsonb;doc jsonb;
 accepted jsonb:='[]';body text;part text;m bigint;
begin
 select * into s from mayak_private.vestnik_settings where singleton for update;
 if p_hash is null or p_hash<>s.token_hash then raise exception 'Unauthorized' using errcode='28000';end if;
 select * into r from mayak_private.vestnik_monitor_runs where slot=p_slot and preview=p_preview for update;
 if not found or r.lease is distinct from p_lease or r.state<>'building' then return false;end if;
 if p_slot<>date_trunc('hour',now()) or r.started_at<now()-interval '5 minutes'
  or not p_preview and (not s.enabled or not s.monitor_enabled) then return false;end if;
 if pg_column_size(p_result)>500000 then raise exception 'Result too large';end if;
 if p_result->>'state'<>'ready' or p_result->>'state' is null then
  update mayak_private.vestnik_monitor_runs set state='failed',finished_at=now(),report=p_result where slot=p_slot and preview=p_preview;
  return true;
 end if;
 if jsonb_array_length(coalesce(p_result->'selected','[]'))>3 then raise exception 'Too many alerts';end if;
 for x in select value from jsonb_array_elements(coalesce(p_result->'selected','[]')) loop
  select value into doc from jsonb_array_elements(coalesce(p_result->'documents','[]')) where value->>'id'=x->>'id' limit 1;
  if doc is null or doc->>'url' is distinct from x->>'url' or
   coalesce(x->>'revision','') !~ '^[a-f0-9]{64}$' or coalesce(x->>'event_key','') !~ '^[a-f0-9]{64}$' or
   coalesce(x->>'fingerprint','') !~ '^[a-f0-9]{64}$' or
   coalesce(x->>'category','') not in ('вода','электричество','газ','дороги','транспорт','предупреждение') or
   coalesce(length(x->>'quote'),0) not between 20 and 300 or position(x->>'quote' in doc->>'body')=0 then
   raise exception 'Ungrounded alert';
  end if;
  if coalesce(x->>'update_of','')<>'' then
   if x->>'event_key'<>x->>'update_of' or not exists(select 1 from mayak_private.vestnik_notices where event_key=x->>'update_of') then raise exception 'Unknown update';end if;
  elsif x->>'event_key'<>x->>'revision' then raise exception 'Invalid event key';end if;
  if not exists(select 1 from mayak_private.vestnik_notices where revision=x->>'revision' or
   payload->>'id'=x->>'id' and payload->>'category'=x->>'category' and payload->>'fingerprint'=x->>'fingerprint') then
   if not exists(select 1 from jsonb_array_elements(accepted) a where a->>'revision'=x->>'revision') then accepted:=accepted||jsonb_build_array(x);end if;
  end if;
 end loop;
 if not p_preview then
  for x in select value from jsonb_array_elements(coalesce(p_result->'documents','[]')) limit 80 loop
   if length(x->>'id') between 1 and 200 and pg_column_size(x)<16000 then
    insert into mayak_private.vestnik_documents(id,payload) values(x->>'id',x)
     on conflict(id) do update set payload=excluded.payload,fetched_at=now();
   end if;
  end loop;
  for x in select value from jsonb_array_elements(coalesce(p_result->'fingerprints','[]')) limit 80 loop
   if length(x->>'id') between 1 and 200 and x->>'fingerprint' ~ '^[a-f0-9]{64}$' then
    insert into mayak_private.vestnik_seen(id,fingerprint) values(x->>'id',x->>'fingerprint')
     on conflict(id) do update set fingerprint=excluded.fingerprint,checked_at=now();
   end if;
  end loop;
 end if;
 body:='Важное по Астрахани · '||to_char(now() at time zone 'Europe/Astrakhan','DD.MM HH24:MI')||E'\n';
 for x in select value from jsonb_array_elements(accepted) loop
  part:=E'\n• '||case when coalesce(x->>'update_of','')<>'' then 'Обновление · ' else '' end||
   initcap(x->>'category')||': '||(x->>'quote')||E'\n'||(x->>'url');
  body:=body||part;
 end loop;
 if length(body)>2000 then raise exception 'Alert too long';end if;
 if not p_preview and jsonb_array_length(accepted)>0 then
  insert into public.mayak_messages(user_id,name,text,nonce,kind,file_meta)
   values(null,'Вестник · важное',body,'vestnik:alert:'||to_char(p_slot at time zone 'UTC','YYYYMMDDHH24'),'text',
    jsonb_build_object('bot','vestnik','mode','alert','slot',p_slot)) returning id into m;
  perform mayak_private.vestnik_remember(accepted,m);
 end if;
 update mayak_private.vestnik_monitor_runs set state=case when p_preview then 'preview' when m is not null then 'published' else 'quiet' end,
  finished_at=now(),message_id=m,report=(p_result-'documents'-'fingerprints'-'text')||jsonb_build_object('selected',accepted,'text',case when jsonb_array_length(accepted)>0 then body else null end)
  where slot=p_slot and preview=p_preview;
 if not p_preview then
  delete from mayak_private.vestnik_seen where checked_at<now()-interval '90 days';
  delete from mayak_private.vestnik_notices where sent_at<now()-interval '90 days';
  delete from mayak_private.vestnik_monitor_runs where slot<now()-interval '90 days';
 end if;
 return true;
end$$;

create or replace function mayak_private.vestnik_publish() returns bigint language plpgsql security definer set search_path='' as $$
declare d date:=(now() at time zone 'Europe/Astrakhan')::date;c time:=(now() at time zone 'Europe/Astrakhan')::time;
 r mayak_private.vestnik_runs;m bigint;
begin
 perform 1 from mayak_private.vestnik_settings where singleton for update;
 if c<time '08:00' or c>=time '08:15' or not exists(select 1 from mayak_private.vestnik_settings where enabled) then return null;end if;
 select * into r from mayak_private.vestnik_runs where day=d and not preview for update;
 if not found or r.state<>'ready' or r.calendar_code is null or r.calendar_code not in (0,2) or r.ready_at is null or r.ready_at<now()-interval '18 minutes' then return null;end if;
 insert into public.mayak_messages(user_id,name,text,nonce,kind,file_meta)
 values(null,'Утренний вестник',r.text,'vestnik:'||d::text,'text',jsonb_build_object('bot','vestnik','date',d)) returning id into m;
 perform mayak_private.vestnik_remember(r.report->'selected',m);
 update mayak_private.vestnik_runs set state='published',published_at=now(),message_id=m where day=d and not preview;
 return m;
end$$;

create function mayak_private.vestnik_monitor_wake(p_preview boolean default false) returns bigint
 language plpgsql security definer set search_path='' as $$
declare t text;r bigint;
begin
 if not p_preview and (not exists(select 1 from mayak_private.vestnik_settings where enabled and monitor_enabled) or
  exists(select 1 from mayak_private.vestnik_monitor_runs where slot=date_trunc('hour',now()) and not preview and state in ('published','quiet'))) then return null;end if;
 select decrypted_secret into t from vault.decrypted_secrets where name='mayak_vestnik_job_token';
 select net.http_post(url:='https://cfzzxkmctwrclhphqslr.supabase.co/functions/v1/vestnik?forceFunctionRegion=eu-west-3',
  headers:=jsonb_build_object('Content-Type','application/json','x-region','eu-west-3','x-vestnik-token',t),
  body:=jsonb_build_object('preview',p_preview,'mode','monitor'),timeout_milliseconds:=100000) into r;
 return r;
end$$;
create function public.mayak_vestnik_monitor_claim(p_hash text,p_preview boolean default false) returns jsonb
 language sql security invoker set search_path='' as $$select mayak_private.vestnik_monitor_claim(p_hash,p_preview)$$;
create function public.mayak_vestnik_monitor_finish(p_hash text,p_slot timestamptz,p_preview boolean,p_lease uuid,p_result jsonb) returns boolean
 language sql security invoker set search_path='' as $$select mayak_private.vestnik_monitor_finish(p_hash,p_slot,p_preview,p_lease,p_result)$$;
revoke all on function mayak_private.vestnik_remember(jsonb,bigint),mayak_private.vestnik_monitor_claim(text,boolean),
 mayak_private.vestnik_monitor_finish(text,timestamptz,boolean,uuid,jsonb),mayak_private.vestnik_monitor_wake(boolean),
 public.mayak_vestnik_monitor_claim(text,boolean),public.mayak_vestnik_monitor_finish(text,timestamptz,boolean,uuid,jsonb) from public,anon,authenticated;
grant execute on function mayak_private.vestnik_monitor_claim(text,boolean),mayak_private.vestnik_monitor_finish(text,timestamptz,boolean,uuid,jsonb),
 public.mayak_vestnik_monitor_claim(text,boolean),public.mayak_vestnik_monitor_finish(text,timestamptz,boolean,uuid,jsonb) to service_role;
do $$begin
 if to_regnamespace('cron') is not null then
  -- One hourly scan, with bounded retries if its source/editor/request failed.
  perform cron.schedule('mayak-vestnik-hourly','5,8,11 * * * *','select mayak_private.vestnik_monitor_wake()');
 end if;
end$$;
notify pgrst,'reload schema';
commit;
