begin;
-- Service-only state: no new access to conversations or user profiles.
create table mayak_private.vestnik_settings (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 token_hash text not null, latitude double precision not null default 46.3479,
 longitude double precision not null default 48.0336
);
create table mayak_private.vestnik_calendar (
 year integer primary key check(year between 2026 and 2100), days text not null check(days ~ '^[012]+$'),
 refreshed_at timestamptz not null default now(), check(length(days) in (365,366))
);
create table mayak_private.vestnik_documents (
 id text primary key, payload jsonb not null check(pg_column_size(payload)<16000),
 fetched_at timestamptz not null default now()
);
create table mayak_private.vestnik_runs (
 day date not null, preview boolean not null default false, state text not null,
 lease uuid, started_at timestamptz not null default now(), attempts integer not null default 0,
 ready_at timestamptz, published_at timestamptz, calendar_code integer,
 text text check(length(text)<=2000), report jsonb, message_id bigint references public.mayak_messages(id),
 primary key(day,preview), check(state in ('building','ready','published','skipped','failed'))
);
alter table mayak_private.vestnik_settings enable row level security;
alter table mayak_private.vestnik_calendar enable row level security;
alter table mayak_private.vestnik_documents enable row level security;
alter table mayak_private.vestnik_runs enable row level security;
revoke all on mayak_private.vestnik_settings,mayak_private.vestnik_calendar,
 mayak_private.vestnik_documents,mayak_private.vestnik_runs from public,anon,authenticated;
create index vestnik_documents_age on mayak_private.vestnik_documents(fetched_at);
create unique index mayak_vestnik_nonce on public.mayak_messages(nonce)
 where user_id is null and nonce like 'vestnik:%';

-- A dedicated scheduler credential stays inside Vault, never in source or the cron command.
do $$declare t text;begin
 t:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 if to_regnamespace('vault') is not null then
  perform vault.create_secret(t,'mayak_vestnik_job_token','Morning bulletin scheduler');
 end if;
 insert into mayak_private.vestnik_settings(token_hash) values(encode(sha256(convert_to(t,'UTF8')),'hex'));
end$$;

create function mayak_private.vestnik_claim(p_hash text,p_preview boolean default false) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare d date:=(clock_timestamp() at time zone 'Europe/Astrakhan')::date;
 c time:=(clock_timestamp() at time zone 'Europe/Astrakhan')::time;
 s mayak_private.vestnik_settings;r mayak_private.vestnik_runs;l uuid:=gen_random_uuid();
begin
 select * into s from mayak_private.vestnik_settings where singleton for update;
 if p_hash is null or p_hash<>s.token_hash then raise exception 'Unauthorized' using errcode='28000';end if;
 if not p_preview and (not s.enabled or c<time '07:57' or c>=time '08:15') then return null;end if;
 select * into r from mayak_private.vestnik_runs where day=d and preview=p_preview for update;
 if found and (r.state in ('ready','published','skipped') or r.attempts>=3 or
   (r.state='building' and r.started_at>now()-interval '2 minutes')) then return null;end if;
 insert into mayak_private.vestnik_runs(day,preview,state,lease,attempts) values(d,p_preview,'building',l,1)
 on conflict(day,preview) do update set state='building',lease=l,started_at=now(),attempts=vestnik_runs.attempts+1;
 return jsonb_build_object('day',d,'lease',l,'latitude',s.latitude,'longitude',s.longitude,
 'calendar',(select row_to_json(x) from mayak_private.vestnik_calendar x where year=extract(year from d)),
 'documents',(select coalesce(jsonb_agg(payload),'[]') from mayak_private.vestnik_documents where fetched_at>now()-interval '60 days'),
 'station',(select jsonb_build_object('measured_at',measured_at,'received_at',received_at,'valid',sensor_valid,'temperature',temperature,'humidity',humidity)
   from public.mayak_weather_state where station_id='astrakhan-lit'),
 'night',(select jsonb_build_object('measured_at',measured_at,'temperature',temperature)
   from public.mayak_weather_samples where station_id='astrakhan-lit'
    and measured_at between (d::timestamp at time zone 'Europe/Astrakhan') - interval '20 minutes'
      and (d::timestamp at time zone 'Europe/Astrakhan') + interval '20 minutes'
   order by abs(extract(epoch from measured_at-(d::timestamp at time zone 'Europe/Astrakhan'))) limit 1));
end$$;

create function mayak_private.vestnik_finish(p_hash text,p_day date,p_preview boolean,p_lease uuid,p_result jsonb) returns boolean
 language plpgsql security definer set search_path='' as $$
declare r mayak_private.vestnik_runs;x jsonb;cal jsonb:=p_result->'calendar';
begin
 if not exists(select 1 from mayak_private.vestnik_settings where token_hash=p_hash) then raise exception 'Unauthorized' using errcode='28000';end if;
 select * into r from mayak_private.vestnik_runs where day=p_day and preview=p_preview for update;
 if not found or r.lease is distinct from p_lease or r.state<>'building' then return false;end if;
 if pg_column_size(p_result)>500000 then raise exception 'Result too large';end if;
 if cal is not null and length(cal->>'days') in (365,366) and cal->>'days' ~ '^[012]+$' then
  insert into mayak_private.vestnik_calendar(year,days) values((cal->>'year')::int,cal->>'days')
   on conflict(year) do update set days=excluded.days,refreshed_at=now();
 end if;
 for x in select value from jsonb_array_elements(coalesce(p_result->'documents','[]')) limit 80 loop
  if length(x->>'id') between 1 and 200 and pg_column_size(x)<16000 then
   insert into mayak_private.vestnik_documents(id,payload) values(x->>'id',x)
    on conflict(id) do update set payload=excluded.payload,fetched_at=now();
  end if;
 end loop;
 delete from mayak_private.vestnik_documents where fetched_at<now()-interval '90 days';
 update mayak_private.vestnik_runs set state=case when p_result->>'state'='ready' and (p_result->>'calendar_code')::int in (0,2)
   and length(btrim(p_result->>'text')) between 1 and 2000 then 'ready'
   when p_result->>'state'='skipped' then 'skipped' else 'failed' end,
  calendar_code=(p_result->>'calendar_code')::int,text=p_result->>'text',ready_at=now(),
  report=p_result-'documents'-'calendar'-'text' where day=p_day and preview=p_preview;
 return true;
end$$;

create function mayak_private.vestnik_publish() returns bigint language plpgsql security definer set search_path='' as $$
declare d date:=(now() at time zone 'Europe/Astrakhan')::date;c time:=(now() at time zone 'Europe/Astrakhan')::time;
 r mayak_private.vestnik_runs;m bigint;
begin
 if c<time '08:00' or c>=time '08:15' or not exists(select 1 from mayak_private.vestnik_settings where enabled) then return null;end if;
 select * into r from mayak_private.vestnik_runs where day=d and not preview for update;
 if not found or r.state<>'ready' or r.calendar_code is null or r.calendar_code not in (0,2) or r.ready_at is null or r.ready_at<now()-interval '18 minutes' then return null;end if;
 insert into public.mayak_messages(user_id,name,text,nonce,kind,file_meta)
 values(null,'Утренний вестник',r.text,'vestnik:'||d::text,'text',jsonb_build_object('bot','vestnik','date',d)) returning id into m;
 update mayak_private.vestnik_runs set state='published',published_at=now(),message_id=m where day=d and not preview;
 return m;
end$$;

create function mayak_private.vestnik_wake(p_preview boolean default false) returns bigint
 language plpgsql security definer set search_path='' as $$
declare t text;d date:=(now() at time zone 'Europe/Astrakhan')::date;r bigint;
begin
 if not p_preview then
  if not exists(select 1 from mayak_private.vestnik_settings where enabled) then return null;end if;
  perform mayak_private.vestnik_publish();
  if exists(select 1 from mayak_private.vestnik_runs where day=d and not preview and state in ('ready','published','skipped')) then return null;end if;
 end if;
 select decrypted_secret into t from vault.decrypted_secrets where name='mayak_vestnik_job_token';
 select net.http_post(url:='https://cfzzxkmctwrclhphqslr.supabase.co/functions/v1/vestnik?forceFunctionRegion=eu-west-3',
  headers:=jsonb_build_object('Content-Type','application/json','x-region','eu-west-3','x-vestnik-token',t),
  body:=jsonb_build_object('preview',p_preview),timeout_milliseconds:=100000) into r;
 return r;
end$$;

create function public.mayak_vestnik_claim(p_hash text,p_preview boolean default false) returns jsonb
 language sql security invoker set search_path='' as $$select mayak_private.vestnik_claim(p_hash,p_preview)$$;
create function public.mayak_vestnik_finish(p_hash text,p_day date,p_preview boolean,p_lease uuid,p_result jsonb) returns boolean
 language sql security invoker set search_path='' as $$select mayak_private.vestnik_finish(p_hash,p_day,p_preview,p_lease,p_result)$$;
revoke all on function mayak_private.vestnik_claim(text,boolean),mayak_private.vestnik_finish(text,date,boolean,uuid,jsonb),
 mayak_private.vestnik_publish(),mayak_private.vestnik_wake(boolean),public.mayak_vestnik_claim(text,boolean),
 public.mayak_vestnik_finish(text,date,boolean,uuid,jsonb) from public,anon,authenticated;
grant execute on function mayak_private.vestnik_claim(text,boolean),mayak_private.vestnik_finish(text,date,boolean,uuid,jsonb),
 public.mayak_vestnik_claim(text,boolean),public.mayak_vestnik_finish(text,date,boolean,uuid,jsonb) to service_role;
-- Preserve ordinary/direct notifications; the dedicated null-author bulletin also gets push.
-- Join notices and old messages whose authors were removed remain excluded as before.
create function mayak_private.vestnik_push_claim(p_id bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_msg public.mayak_messages;v_key text;v_subs jsonb;
begin
 update public.mayak_messages set push_at=now(),push_tries=push_tries+1
  where id=p_id and pushed is null and deleted is null and created>now()-interval '15 minutes'
   and push_tries<6 and (push_at is null or push_at<now()-interval '20 seconds') returning * into v_msg;
 if not found then return null;end if;
 select jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,
  'badge',(select count(*) from public.mayak_messages x where x.deleted is null
   and (x.user_id<>m.id or (x.user_id is null and x.nonce like 'vestnik:%' and x.file_meta->>'bot'='vestnik'))
   and ((x.peer_a is null and x.id>m.last_read)
    or (m.id in (x.peer_a,x.peer_b) and x.id>coalesce((select r.last_read from public.mayak_reads r where r.user_id=m.id and r.peer=x.user_id),0))))))
 into v_subs from mayak_private.push_subscriptions s join public.mayak_members m on m.id=s.user_id
 where (s.user_id<>v_msg.user_id or (v_msg.user_id is null and v_msg.nonce like 'vestnik:%' and v_msg.file_meta->>'bot'='vestnik'))
  and (v_msg.peer_a is null or s.user_id in (v_msg.peer_a,v_msg.peer_b))
  and (v_msg.push_pending is null or s.endpoint=any(v_msg.push_pending));
 if v_subs is null then
  update public.mayak_messages set pushed=now(),push_pending=null where id=p_id;return null;
 end if;
 begin select decrypted_secret into v_key from vault.decrypted_secrets where name='mayak_vapid_private_key';
 exception when others then v_key:=null;end;
 return jsonb_build_object('vapid',v_key,'id',v_msg.id,'title',case when v_msg.peer_a is null then v_msg.name else v_msg.name||' · лично' end,
  'body',left(v_msg.text,200),'subscriptions',v_subs);
end$$;
create or replace function public.mayak_push_claim(p_id bigint) returns jsonb language sql security invoker set search_path=''
 as $$select mayak_private.vestnik_push_claim(p_id)$$;
revoke all on function mayak_private.vestnik_push_claim(bigint),public.mayak_push_claim(bigint) from public,anon,authenticated;
grant execute on function mayak_private.vestnik_push_claim(bigint),public.mayak_push_claim(bigint) to service_role;
-- UTC+4. The database publishes a prepared bulletin at 08:00; retries stop at 08:15.
do $$begin
 if to_regnamespace('cron') is not null then
  perform cron.schedule('mayak-vestnik-prepare','57-59 3 * * *','select mayak_private.vestnik_wake()');
  perform cron.schedule('mayak-vestnik-publish','0-14 4 * * *','select mayak_private.vestnik_wake()');
 end if;
end$$;
notify pgrst,'reload schema';
commit;
