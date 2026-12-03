-- Formatting only. Keep the existing service-only validation, locks and deduplication.
do $format$
declare definition text;
 old_heading text:=$old$body:='Важное по Астрахани · '$old$;
 new_heading text:=$new$body:='❗ Важное по Астрахани · '$new$;
 old_item text:=$old$part:=E'\n• '||case when coalesce(x->>'update_of','')<>'' then 'Обновление · ' else '' end||
   initcap(x->>'category')$old$;
 new_item text:=$new$part:=E'\n'||case x->>'category' when 'вода' then '💧' when 'электричество' then '⚡'
   when 'газ' then '🔥' when 'дороги' then '🚧' when 'транспорт' then '🚌' else '⚠️' end||' '||
   case when coalesce(x->>'update_of','')<>'' then '🔄 Обновление · ' else '' end||initcap(x->>'category')$new$;
begin
 select pg_get_functiondef('mayak_private.vestnik_monitor_finish(text,timestamptz,boolean,uuid,jsonb)'::regprocedure) into definition;
 if position(old_heading in definition)=0 or position(old_item in definition)=0 then
  raise exception 'Unexpected alert formatter: review the current function before changing it';
 end if;
 definition:=replace(replace(definition,old_heading,new_heading),old_item,new_item);
 execute definition;
end $format$;
