begin;
-- 09.12.2026: три независимых канала. Старые измерения не получают выдуманного давления.
alter table public.mayak_weather_state
 add column temperature_valid boolean,
 add column humidity_valid boolean,
 add column pressure_valid boolean not null default false,
 add column pressure_mmhg double precision check(pressure_mmhg is null or pressure_mmhg between 200 and 900),
 add column pressure_suspect boolean not null default false,
 add constraint weather_pressure_present check(not pressure_valid or pressure_mmhg is not null);
alter table public.mayak_weather_samples
 alter column temperature drop not null,
 alter column humidity drop not null,
 add column pressure_mmhg double precision check(pressure_mmhg is null or pressure_mmhg between 200 and 900),
 add column pressure_suspect boolean not null default false;

create or replace function mayak_private.weather_ingest(p_hash text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 v_station text:=p_payload->>'station_id'; v_key mayak_private.weather_keys;
 v_previous public.mayak_weather_state;
 v_time timestamptz;v_boot uuid;v_sequence bigint;v_valid boolean;
 v_tv boolean;v_hv boolean;v_pv boolean;v_ps boolean;v_t double precision;v_h double precision;v_p double precision;
 v_rssi integer;v_firmware text;v_weather jsonb;v_now timestamptz:=clock_timestamp();v_flag text;
begin
 select * into v_key from mayak_private.weather_keys where station_id=v_station and enabled for update;
 if not found or p_hash is null or p_hash<>v_key.token_hash then raise exception 'Неверный ключ станции.' using errcode='28000';end if;
 if jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>4096 or
    jsonb_typeof(p_payload->'sensor_valid') is distinct from 'boolean' or
    jsonb_typeof(p_payload->'sequence') is distinct from 'number' or
    jsonb_typeof(p_payload->'rssi') is distinct from 'number'
 then raise exception 'Неверный пакет.' using errcode='22023';end if;
 foreach v_flag in array array['temperature_valid','humidity_valid','pressure_valid','pressure_suspect'] loop
  if p_payload?v_flag and jsonb_typeof(p_payload->v_flag) is distinct from 'boolean'
  then raise exception 'Неверный статус канала.' using errcode='22023';end if;
 end loop;
 v_time:=(p_payload->>'measured_at')::timestamptz;v_boot:=(p_payload->>'boot_id')::uuid;
 v_sequence:=(p_payload->>'sequence')::bigint;v_valid:=(p_payload->>'sensor_valid')::boolean;
 v_tv:=coalesce((p_payload->>'temperature_valid')::boolean,v_valid);
 v_hv:=coalesce((p_payload->>'humidity_valid')::boolean,v_valid);
 v_pv:=coalesce((p_payload->>'pressure_valid')::boolean,false);
 v_ps:=v_pv and coalesce((p_payload->>'pressure_suspect')::boolean,false);
 v_rssi:=(p_payload->>'rssi')::integer;v_firmware:=p_payload->>'firmware';
 if v_time is null or v_time<v_now-interval '10 minutes' or v_time>v_now+interval '60 seconds' or
    v_boot is null or v_sequence is null or v_sequence<=0 or v_rssi is null or v_rssi not between -127 and 0 or
    v_valid is null or v_firmware is null or length(v_firmware) not between 1 and 32 or v_valid is distinct from (v_tv and v_hv)
 then raise exception 'Неверные метаданные.' using errcode='22023';end if;
 if v_tv then
  v_t:=(p_payload->>'temperature')::double precision;
  if v_t is null or not(v_t between -50 and 150) then raise exception 'Неверная температура.' using errcode='22023';end if;
 end if;
 if v_hv then
  v_h:=(p_payload->>'humidity')::double precision;
  if v_h is null or not(v_h between 0 and 100) then raise exception 'Неверная влажность.' using errcode='22023';end if;
 end if;
 if v_pv then
  v_p:=(p_payload->>'pressure_mmhg')::double precision;
  if v_p is null or not(v_p between 200 and 900) then raise exception 'Неверное давление.' using errcode='22023';end if;
 end if;
 select * into v_previous from public.mayak_weather_state where station_id=v_station;
 if found then
  if v_time<=v_previous.measured_at or (v_boot=v_previous.boot_id and v_sequence<=v_previous.sequence)
  then return jsonb_build_object('ok',true,'duplicate',true);end if;
  if v_now-v_previous.received_at<interval '30 seconds' then raise exception 'Слишком частые пакеты.' using errcode='P0001';end if;
 end if;
 v_weather:=case when jsonb_typeof(p_payload->'weather')='object' then p_payload->'weather' else v_previous.weather end;
 insert into public.mayak_weather_state(station_id,received_at,measured_at,sensor_valid,temperature,humidity,last_good_at,
   rssi,firmware,boot_id,sequence,weather,temperature_valid,humidity_valid,pressure_valid,pressure_mmhg,pressure_suspect)
 values(v_station,v_now,v_time,v_valid,v_t,v_h,case when v_valid then v_time else v_previous.last_good_at end,
   v_rssi,v_firmware,v_boot,v_sequence,v_weather,v_tv,v_hv,v_pv,v_p,v_ps)
 on conflict(station_id) do update set received_at=excluded.received_at,measured_at=excluded.measured_at,sensor_valid=excluded.sensor_valid,
 temperature=excluded.temperature,humidity=excluded.humidity,last_good_at=excluded.last_good_at,rssi=excluded.rssi,
 firmware=excluded.firmware,boot_id=excluded.boot_id,sequence=excluded.sequence,weather=excluded.weather,
 temperature_valid=excluded.temperature_valid,humidity_valid=excluded.humidity_valid,pressure_valid=excluded.pressure_valid,
 pressure_mmhg=excluded.pressure_mmhg,pressure_suspect=excluded.pressure_suspect;
 if v_tv or v_hv or v_pv then
  insert into public.mayak_weather_samples(station_id,bucket,measured_at,temperature,humidity,pressure_mmhg,pressure_suspect)
   values(v_station,date_trunc('minute',v_time),v_time,v_t,v_h,v_p,v_ps)
  on conflict(station_id,bucket) do update set measured_at=excluded.measured_at,temperature=excluded.temperature,
    humidity=excluded.humidity,pressure_mmhg=excluded.pressure_mmhg,pressure_suspect=excluded.pressure_suspect;
 end if;
 delete from public.mayak_weather_samples where station_id=v_station and bucket<v_now-interval '30 days';
 return jsonb_build_object('ok',true,'duplicate',false,'received_at',v_now);
end;
$$;

create or replace function mayak_private.weather_get(p_minutes integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not mayak_private.is_member() then raise exception 'Войдите в Маяк.' using errcode='42501';end if;
 if p_minutes is null or p_minutes not in (30,60,180,360,720,1440) then raise exception 'Неверный период.' using errcode='22023';end if;
 return jsonb_build_object('server_time',now(),'station',jsonb_build_object('id','astrakhan-lit','city','Астрахань','location','5-я Литейная','timezone','Europe/Astrakhan'),
  'latest',(select (to_jsonb(s)-'boot_id'-'sequence') || jsonb_build_object(
    'temperature_valid',coalesce(s.temperature_valid,s.sensor_valid),
    'humidity_valid',coalesce(s.humidity_valid,s.sensor_valid)) from public.mayak_weather_state s where station_id='astrakhan-lit'),
  'history',coalesce((select jsonb_agg(jsonb_build_object('time',h.measured_at,'temperature',h.temperature,'humidity',h.humidity,
    'pressure_mmhg',h.pressure_mmhg,'pressure_suspect',h.pressure_suspect) order by h.measured_at)
    from (select * from public.mayak_weather_samples where station_id='astrakhan-lit'
      and measured_at>=now()-make_interval(mins=>p_minutes) and measured_at<=now()+interval '60 seconds'
      order by measured_at desc limit 1441) h),'[]'::jsonb));
end;
$$;

create or replace function meteostation_private.read_snapshot(p_minutes integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_minutes is null or p_minutes not in (30,60,180,360,720,1440) then
  raise exception 'Неверный период.' using errcode='22023';end if;
 return jsonb_build_object('server_time',now(),
  'station',jsonb_build_object('id','astrakhan-lit','city','Астрахань','location','5-я Литейная','timezone','Europe/Astrakhan'),
  'latest',(select jsonb_build_object(
   'received_at',s.received_at,'measured_at',s.measured_at,'sensor_valid',s.sensor_valid,
   'temperature_valid',coalesce(s.temperature_valid,s.sensor_valid),'humidity_valid',coalesce(s.humidity_valid,s.sensor_valid),
   'pressure_valid',s.pressure_valid,'pressure_suspect',s.pressure_suspect,
   'temperature',case when coalesce(s.temperature_valid,s.sensor_valid) then s.temperature else null end,
   'humidity',case when coalesce(s.humidity_valid,s.sensor_valid) then s.humidity else null end,
   'pressure_mmhg',case when s.pressure_valid then s.pressure_mmhg else null end,
   'weather',case when s.weather is null then null else jsonb_build_object(
    'temperature',s.weather->'temperature','humidity',s.weather->'humidity',
    'feels_like',s.weather->'feels_like','wind',s.weather->'wind','code',s.weather->'code',
    'observed_at',s.weather->'observed_at','sunrise',s.weather->'sunrise','sunset',s.weather->'sunset') end)
    from public.mayak_weather_state s where s.station_id='astrakhan-lit'),
  'history',coalesce((select jsonb_agg(jsonb_build_object('time',h.measured_at,'temperature',h.temperature,'humidity',h.humidity,
    'pressure_mmhg',h.pressure_mmhg,'pressure_suspect',h.pressure_suspect) order by h.measured_at)
    from (select * from public.mayak_weather_samples where station_id='astrakhan-lit'
      and measured_at>=now()-make_interval(mins=>p_minutes) and measured_at<=now()+interval '60 seconds'
      order by measured_at desc limit 1441) h),'[]'::jsonb));
end;
$$;
-- CREATE OR REPLACE сохраняет существующие ACL; явные ограничения записи дополнительно фиксируем.
revoke all on function mayak_private.weather_ingest(text,jsonb),public.mayak_weather_ingest(text,jsonb) from public,anon,authenticated;
grant execute on function mayak_private.weather_ingest(text,jsonb),public.mayak_weather_ingest(text,jsonb) to service_role;
comment on column public.mayak_weather_state.pressure_mmhg is 'Местное абсолютное давление BMP280, мм рт.ст.; без коррекции по интернет-погоде/высоте.';
commit;

