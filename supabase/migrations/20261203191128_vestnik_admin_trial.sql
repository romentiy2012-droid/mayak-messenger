begin;
-- Pin the test audience to the existing sole owner, never to client metadata.
alter table mayak_private.vestnik_settings add column trial_recipient uuid references public.mayak_members(id) on delete set null;
alter table mayak_private.vestnik_settings add column area jsonb;
do $$begin
 if (select count(*) from public.mayak_members where owner)>1 then raise exception 'Ambiguous bulletin owner';end if;
 update mayak_private.vestnik_settings set trial_recipient=(select id from public.mayak_members where owner);
end$$;
create function mayak_private.vestnik_recipient(p_actor uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from mayak_private.vestnik_settings s join public.mayak_members m on m.id=s.trial_recipient where m.id=p_actor and m.owner)
$$;
revoke all on function mayak_private.vestnik_recipient(uuid) from public,anon;
grant execute on function mayak_private.vestnik_recipient(uuid) to authenticated,service_role;
create policy vestnik_test_audience on public.mayak_messages as restrictive for select to authenticated using
 (user_id is not null or nonce not like 'vestnik:%' or (select mayak_private.vestnik_recipient(auth.uid())));

-- SECURITY DEFINER message APIs must enforce the same restriction before reading/mutating/returning a row.
do $guards$
declare f record;definition text;guard text;param text;
begin
 for f in select p.oid,p.proname from pg_proc p where p.pronamespace='mayak_private'::regnamespace
  and p.proname in ('react','heard','edit','remove','post_to','attach_to','poll_create','poll_get','poll_vote','poll_close','video_begin') loop
  param:=case when f.proname in ('post_to','attach_to','poll_create','video_begin') then 'p_reply' else 'p_id' end;
  guard:=format(E'\n if exists(select 1 from public.mayak_messages where id=%s and user_id is null and nonce like ''vestnik:%%'') and not mayak_private.vestnik_recipient(auth.uid()) then raise exception ''Сообщение не найдено.'' using errcode=''42501'';end if;\n',param);
  definition:=pg_get_functiondef(f.oid);
  if position(E'\nbegin' in lower(definition))=0 then raise exception 'Unexpected function %',f.proname;end if;
  definition:=overlay(definition placing E'\nbegin'||guard from position(E'\nbegin' in lower(definition)) for 6);
  execute definition;
 end loop;
end $guards$;

-- Both push subscriptions and badges honour the pinned audience. Normal/direct messages retain their rules.
do $push$
declare definition text;
begin
 definition:=pg_get_functiondef('mayak_private.vestnik_push_claim(bigint)'::regprocedure);
 if position('where x.deleted is null' in definition)=0 or position('where (s.user_id<>v_msg.user_id' in definition)=0 then raise exception 'Unexpected push function';end if;
 definition:=replace(definition,'where x.deleted is null',E'where x.deleted is null and (x.user_id is not null or x.nonce not like ''vestnik:%'' or mayak_private.vestnik_recipient(m.id))');
 definition:=replace(definition,'where (s.user_id<>v_msg.user_id',E'where (v_msg.user_id is not null or v_msg.nonce not like ''vestnik:%'' or mayak_private.vestnik_recipient(m.id)) and (s.user_id<>v_msg.user_id');
 execute definition;
end $push$;

-- Production runs are fenced to the preparation/publication window, including manual wakes.
do $clock$
declare definition text;
begin
 definition:=pg_get_functiondef('mayak_private.vestnik_publish()'::regprocedure);
 if position('08:00' in definition)=0 or position('08:15' in definition)=0 then raise exception 'Unexpected bulletin clock';end if;
 execute replace(replace(definition,'08:00','09:00'),'08:15','09:15');
 definition:=pg_get_functiondef('mayak_private.vestnik_claim(text,boolean)'::regprocedure);
 definition:=overlay(definition placing E'begin\n if not p_preview and ((now() at time zone ''Europe/Astrakhan'')::time<time ''08:57'' or (now() at time zone ''Europe/Astrakhan'')::time>=time ''09:15'') then return null;end if;\n' from position('begin' in lower(definition)) for 5);
 execute definition;
end $clock$;
do $area$
declare f regprocedure;definition text;
begin
 foreach f in array array['mayak_private.vestnik_claim(text,boolean)'::regprocedure,'mayak_private.vestnik_monitor_claim(text,boolean)'::regprocedure] loop
  definition:=pg_get_functiondef(f);
  if position('return jsonb_build_object(' in definition)=0 then raise exception 'Unexpected context function';end if;
  execute replace(definition,'return jsonb_build_object(',E'return jsonb_build_object(''area'',s.area,');
 end loop;
end $area$;
do $$begin
 if to_regnamespace('cron') is not null then
  perform cron.schedule('mayak-vestnik-prepare','57-59 4 * * *','select mayak_private.vestnik_wake()');
  perform cron.schedule('mayak-vestnik-publish','0-14 5 * * *','select mayak_private.vestnik_wake()');
 end if;
end$$;
notify pgrst,'reload schema';
commit;
