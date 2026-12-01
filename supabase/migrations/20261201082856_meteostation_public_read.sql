begin;
-- 01.12.2026: пользователь явно выбрал открытую ссылку без входа.
-- Новая функция публикует только погоду фиксированной станции. Права таблиц,
-- приёма ESP32, закрытого weather_get и чата не изменяются.
create schema meteostation_private;
revoke all on schema meteostation_private from public;
create function meteostation_private.read_snapshot(p_minutes integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_minutes is null or p_minutes not in (30,60,180,360,720,1440) then
  raise exception 'Неверный период.' using errcode='22023';
 end if;
 return jsonb_build_object(
  'server_time',now(),
  'station',jsonb_build_object('id','astrakhan-lit','city','Астрахань','location','5-я Литейная','timezone','Europe/Astrakhan'),
  'latest',(select jsonb_build_object(
   'received_at',s.received_at,'measured_at',s.measured_at,
   'sensor_valid',s.sensor_valid,
   'temperature',case when s.sensor_valid then s.temperature else null end,
   'humidity',case when s.sensor_valid then s.humidity else null end,
   'weather',case when s.weather is null then null else jsonb_build_object(
    'temperature',s.weather->'temperature','humidity',s.weather->'humidity',
    'feels_like',s.weather->'feels_like','wind',s.weather->'wind',
    'code',s.weather->'code','observed_at',s.weather->'observed_at',
    'sunrise',s.weather->'sunrise','sunset',s.weather->'sunset') end)
   from public.mayak_weather_state s where s.station_id='astrakhan-lit'),
  'history',coalesce((select jsonb_agg(jsonb_build_object('time',h.measured_at,
    'temperature',h.temperature,'humidity',h.humidity) order by h.measured_at)
   from (select measured_at,temperature,humidity from public.mayak_weather_samples
    where station_id='astrakhan-lit'
    and measured_at>=now()-make_interval(mins=>p_minutes)
    and measured_at<=now()+interval '60 seconds'
    order by measured_at desc limit 1441) h),'[]'::jsonb));
end;
$$;
create function public.meteostation_public_get(p_minutes integer default 60)
returns jsonb language sql stable security invoker set search_path='' as $$
 select meteostation_private.read_snapshot(p_minutes);
$$;
revoke all on function meteostation_private.read_snapshot(integer),public.meteostation_public_get(integer) from public;
grant usage on schema meteostation_private to anon,authenticated;
grant execute on function meteostation_private.read_snapshot(integer),public.meteostation_public_get(integer) to anon,authenticated;
comment on function public.meteostation_public_get(integer) is 'Открытый просмотр только метеоданных, одобрен пользователем 01.12.2026; без данных чата и параметров устройства.';
commit;
