-- Закрытый флот. Клиент читает только собственную расстановку и результаты ходов.
create table mayak_private.battles (
 id uuid primary key default gen_random_uuid(),
 a uuid not null references auth.users(id) on delete cascade,
 b uuid not null references auth.users(id) on delete cascade,
 inviter uuid not null, status text not null default 'invited' check(status in ('invited','setup','active','finished','declined','cancelled')),
 ready_a boolean not null default false, ready_b boolean not null default false,
 fleet_a jsonb, fleet_b jsonb, turn uuid, winner uuid,
 created timestamptz not null default now(), updated timestamptz not null default now(),
 reaction jsonb, reaction_a timestamptz, reaction_b timestamptz, check(a<b)
);
create unique index battles_pair_open on mayak_private.battles(a,b) where status in ('invited','setup','active');
create index battles_recent on mayak_private.battles(updated desc);
create table mayak_private.battle_shots (
 id bigint generated always as identity primary key, game uuid not null references mayak_private.battles(id) on delete cascade,
 actor uuid not null, nonce uuid not null, cell integer not null check(cell between 0 and 99),
 result text not null check(result in ('miss','hit','sunk')), sunk jsonb, created timestamptz not null default now(),
 unique(game,actor,nonce),unique(game,actor,cell)
);
alter table mayak_private.battles enable row level security;
alter table mayak_private.battle_shots enable row level security;
revoke all on mayak_private.battles,mayak_private.battle_shots from public,anon,authenticated;
revoke all on sequence mayak_private.battle_shots_id_seq from public,anon,authenticated;

create function mayak_private.battle_validate(p_fleet jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare s jsonb; cells integer[]; allcells integer[]:='{}'; lens integer[]:='{}'; c integer; other integer; n integer; step integer; i integer;
begin
 if jsonb_typeof(p_fleet) is distinct from 'array' or jsonb_array_length(p_fleet)<>10 then return false;end if;
 for s in select value from jsonb_array_elements(p_fleet) loop
  if jsonb_typeof(s) is distinct from 'array' or jsonb_array_length(s) not between 1 and 4 then return false;end if;
  if exists(select 1 from jsonb_array_elements(s) v where jsonb_typeof(v) is distinct from 'number' or v::text !~ '^[0-9]{1,2}$') then return false;end if;
  select array_agg(value::integer order by value::integer) into cells from jsonb_array_elements_text(s);
  n:=cardinality(cells);lens:=array_append(lens,n);
  if cells[1]<0 or cells[n]>99 then return false;end if;
  if n>1 then
   step:=cells[2]-cells[1];if step not in (1,10) then return false;end if;
   if step=1 and cells[1]/10<>cells[n]/10 then return false;end if;
   for i in 2..n loop if cells[i]-cells[i-1]<>step then return false;end if;end loop;
  end if;
  foreach c in array cells loop
   foreach other in array allcells loop
    if abs(c%10-other%10)<=1 and abs(c/10-other/10)<=1 then return false;end if;
   end loop;
  end loop;
  allcells:=allcells||cells;
 end loop;
 select array_agg(v order by v) into lens from unnest(lens) v;
 return lens=ARRAY[1,1,1,1,2,2,2,3,3,4];
exception when others then return false;
end;$$;

-- Внутренний сериализатор не доступен клиенту: вызывается только после проверки участника.
create function mayak_private.battle_view(p_id uuid,p_uid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',g.id,'a',g.a,'b',g.b,'name_a',coalesce(ma.name,'Участник вышел'),'name_b',coalesce(mb.name,'Участник вышел'),
  'inviter',g.inviter,'status',g.status,'ready_a',g.ready_a,'ready_b',g.ready_b,'turn',g.turn,'winner',g.winner,'updated',g.updated,'reaction',g.reaction,
  'fleet',case when p_uid=g.a then g.fleet_a else g.fleet_b end,
  'enemy_remaining',(select coalesce(jsonb_agg(jsonb_array_length(ship)),'[]') from jsonb_array_elements(coalesce(case when p_uid=g.a then g.fleet_b else g.fleet_a end,'[]')) ship
    where exists(select 1 from jsonb_array_elements_text(ship) c where not exists(select 1 from mayak_private.battle_shots h where h.game=g.id and h.actor=p_uid and h.cell=c::integer))),
  'shots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'actor',s.actor,'cell',s.cell,'result',s.result,'sunk',s.sunk,'nonce',s.nonce,'created',s.created) order by s.id),'[]') from mayak_private.battle_shots s where s.game=g.id))
 from mayak_private.battles g left join public.mayak_members ma on ma.id=g.a left join public.mayak_members mb on mb.id=g.b where g.id=p_id and p_uid in(g.a,g.b);
$$;

create function mayak_private.battle(p_action text,p_game uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); g mayak_private.battles; peer uuid; lo uuid; hi uuid; c integer; token uuid; ship jsonb; target jsonb;
 hitship jsonb; outcome text:='miss'; old mayak_private.battle_shots; won boolean:=false; fleet jsonb;
begin
 if uid is null or not mayak_private.is_member() then raise exception 'Войдите в Маяк.' using errcode='42501';end if;
 if p_action is null or p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>4096 then raise exception 'Неверный запрос игры.';end if;
 if p_action='lobby' then
  return jsonb_build_object('server_time',now(),
   'games',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'a',x.a,'b',x.b,'inviter',x.inviter,'status',x.status,'turn',x.turn,'winner',x.winner,'updated',x.updated,'name_a',coalesce(ma.name,'Участник вышел'),'name_b',coalesce(mb.name,'Участник вышел')) order by x.updated desc),'[]') from (select * from mayak_private.battles where uid in(a,b) and status in('invited','setup','active','finished') order by (status='finished'),updated desc limit 30) x left join public.mayak_members ma on ma.id=x.a left join public.mayak_members mb on mb.id=x.b),
   'live',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name_a',ma.name,'name_b',mb.name) order by x.updated desc),'[]') from mayak_private.battles x join public.mayak_members ma on ma.id=x.a join public.mayak_members mb on mb.id=x.b where x.status='active'),
   'ranking',(select coalesce(jsonb_agg(to_jsonb(r) order by r.wins desc,r.losses,r.name),'[]') from (select m.id,m.name,count(*) filter(where x.winner=m.id)::int wins,count(*) filter(where x.winner<>m.id)::int losses from public.mayak_members m join mayak_private.battles x on m.id in(x.a,x.b) and x.status='finished' group by m.id,m.name order by wins desc,losses,m.name limit 20) r));
 end if;
 if p_action='invite' then
  peer:=(p_data->>'peer')::uuid;
  if peer is null or peer=uid or not exists(select 1 from public.mayak_members where id=peer) then raise exception 'Выбери другого участника круга.';end if;
  lo:=least(uid,peer);hi:=greatest(uid,peer);
  perform pg_advisory_xact_lock(hashtextextended(lo::text||hi::text,0));
  select * into g from mayak_private.battles where a=lo and b=hi and status in('invited','setup','active');
  if found then return mayak_private.battle_view(g.id,uid);end if;
  if (select count(*) from mayak_private.battles where inviter=uid and status='invited')>=10 then raise exception 'У тебя уже десять ожидающих вызовов.';end if;
  insert into mayak_private.battles(a,b,inviter) values(lo,hi,uid) returning * into g;
  return mayak_private.battle_view(g.id,uid);
 end if;
 select * into g from mayak_private.battles where id=p_game and uid in(a,b) for update;
 if not found then raise exception 'Эта партия тебе недоступна.' using errcode='42501';end if;
 if p_action='get' then return mayak_private.battle_view(g.id,uid);end if;
 peer:=case when uid=g.a then g.b else g.a end;
 if p_action='cancel' and g.status='invited' and uid=g.inviter then
  update mayak_private.battles set status='cancelled',updated=now() where id=g.id;
 elsif p_action in('accept','decline') and g.status='invited' and uid<>g.inviter then
  if not exists(select 1 from public.mayak_members where id=peer) then raise exception 'Соперник вышел из круга.';end if;
  update mayak_private.battles set status=case when p_action='accept' then 'setup' else 'declined' end,updated=now() where id=g.id;
 elsif p_action='accept' and g.status='setup' and uid<>g.inviter then null;
 elsif p_action='ready' and g.status in('setup','active') then
  fleet:=p_data->'fleet';
  if not mayak_private.battle_validate(fleet) then raise exception 'Нужен полный флот: 4, 3, 3, 2, 2, 2, 1, 1, 1, 1. Корабли не должны касаться.';end if;
  if (case when uid=g.a then g.ready_a else g.ready_b end) then
   if fleet is distinct from (case when uid=g.a then g.fleet_a else g.fleet_b end) then raise exception 'После готовности флот менять нельзя.';end if;
  else
   update mayak_private.battles set fleet_a=case when uid=g.a then fleet else fleet_a end,fleet_b=case when uid=g.b then fleet else fleet_b end,
    ready_a=ready_a or uid=g.a,ready_b=ready_b or uid=g.b,updated=now() where id=g.id returning * into g;
   if g.ready_a and g.ready_b then update mayak_private.battles set status='active',turn=case when random()<0.5 then g.a else g.b end,updated=now() where id=g.id;end if;
  end if;
 elsif p_action='shoot' then
  if coalesce(p_data->>'cell','') !~ '^[0-9]{1,2}$' then raise exception 'Выбери клетку поля.';end if;
  c:=(p_data->>'cell')::integer;token:=(p_data->>'nonce')::uuid;
  if token is null then raise exception 'Нет номера выстрела.';end if;
  select * into old from mayak_private.battle_shots where game=g.id and actor=uid and nonce=token;
  if found then
   if old.cell<>c then raise exception 'Номер выстрела уже использован.';end if;
   return mayak_private.battle_view(g.id,uid);
  end if;
  if g.status<>'active' or g.turn<>uid then raise exception 'Сейчас ход соперника.';end if;
  if not exists(select 1 from public.mayak_members where id=peer) then raise exception 'Соперник вышел из круга. Можно завершить партию.';end if;
  if exists(select 1 from mayak_private.battle_shots where game=g.id and actor=uid and cell=c) then raise exception 'В эту клетку уже стреляли.';end if;
  target:=case when uid=g.a then g.fleet_b else g.fleet_a end;
  for ship in select value from jsonb_array_elements(target) loop
   if ship @> to_jsonb(array[c]) then hitship:=ship;outcome:='hit';exit;end if;
  end loop;
  if hitship is not null and not exists(select 1 from jsonb_array_elements_text(hitship) v where v::integer<>c and not exists(select 1 from mayak_private.battle_shots s where s.game=g.id and s.actor=uid and s.cell=v::integer)) then outcome:='sunk';end if;
  insert into mayak_private.battle_shots(game,actor,nonce,cell,result,sunk) values(g.id,uid,token,c,outcome,case when outcome='sunk' then hitship else null end);
  won:=not exists(select 1 from jsonb_array_elements(target) s cross join lateral jsonb_array_elements_text(s) v where not exists(select 1 from mayak_private.battle_shots h where h.game=g.id and h.actor=uid and h.cell=v::integer));
  update mayak_private.battles set updated=now(),turn=case when outcome='miss' then peer else uid end,status=case when won then 'finished' else status end,winner=case when won then uid else null end where id=g.id;
 elsif p_action='resign' and g.status in('setup','active') then
  update mayak_private.battles set status=case when g.status='setup' then 'cancelled' else 'finished' end,winner=case when g.status='active' then peer else null end,updated=now() where id=g.id;
 elsif p_action='react' and g.status='active' then
  if coalesce(p_data->>'text','') not in('Мимо!','Огонь!','Повезло…') then raise exception 'Выбери быструю реакцию.';end if;
  if (case when uid=g.a then g.reaction_a else g.reaction_b end)>now()-interval '2 seconds' then raise exception 'Подожди пару секунд.';end if;
  update mayak_private.battles set reaction=jsonb_build_object('user',uid,'text',p_data->>'text','at',now()),reaction_a=case when uid=g.a then now() else reaction_a end,reaction_b=case when uid=g.b then now() else reaction_b end where id=g.id;
 else raise exception 'Действие уже недоступно. Обнови партию.';
 end if;
 return mayak_private.battle_view(g.id,uid);
end;$$;

create function public.mayak_battle(p_action text,p_game uuid default null,p_data jsonb default '{}') returns jsonb
 language sql security invoker set search_path='' as $$select mayak_private.battle(p_action,p_game,p_data);$$;
revoke all on function mayak_private.battle_validate(jsonb),mayak_private.battle_view(uuid,uuid),mayak_private.battle(text,uuid,jsonb),public.mayak_battle(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function mayak_private.battle(text,uuid,jsonb),public.mayak_battle(text,uuid,jsonb) to authenticated;
