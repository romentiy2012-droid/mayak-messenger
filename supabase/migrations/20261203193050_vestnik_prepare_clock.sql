-- Shift the original inner preparation fence as well as the scheduler/publication window.
do $clock$
declare definition text;
begin
 definition:=pg_get_functiondef('mayak_private.vestnik_claim(text,boolean)'::regprocedure);
 if position('07:57' in definition)=0 or position('08:15' in definition)=0 then raise exception 'Unexpected inner preparation clock';end if;
 definition:=replace(replace(definition,'07:57','08:57'),'08:15','09:15');
 execute definition;
end $clock$;
