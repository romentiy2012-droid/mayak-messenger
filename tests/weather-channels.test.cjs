const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const req=require('node:module').createRequire(path.join(root,'package.json'));
const {PGlite}=req('@electric-sql/pglite');
test('БД: миграция, старые пакеты, независимые каналы, приватность и права',async()=>{
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
  for(const name of ['202611160001_cloud.sql','20261127091526_meteostation.sql','20261201082856_meteostation_public_read.sql','20261209144054_meteostation_pressure_channels.sql'])await db.exec(fs.readFileSync(path.join(root,'supabase/migrations',name),'utf8'));
  const member='00000000-0000-4000-8000-000000000001',hash='a'.repeat(64),boot='00000000-0000-4000-8000-000000000003';
  await db.query('insert into auth.users values($1)',[member]);await db.query("insert into mayak_members(id,name) values($1,'Тест')",[member]);await db.query("insert into mayak_private.weather_keys values('astrakhan-lit',$1,true)",[hash]);
  const role=async name=>db.exec(`reset role;select set_config('request.jwt.claim.sub','${member}',false);set role ${name}`);
  const pub=async m=>(await db.query('select meteostation_public_get($1) r',[m])).rows[0].r;
  let seq=0;const put=async fields=>{await db.exec("reset role;update mayak_weather_state set received_at=now()-interval '1 minute';set role service_role");return (await db.query('select mayak_weather_ingest($1,$2) r',[hash,JSON.stringify({station_id:'astrakhan-lit',boot_id:boot,sequence:++seq,measured_at:new Date(Date.now()-(300-seq*60)*1000).toISOString(),sensor_valid:true,temperature:26,humidity:42,rssi:-55,firmware:'1.6.0',...fields})])).rows[0].r;};
  await put({firmware:'1.5.0'});await role('anon');let s=await pub(60);assert.equal(s.latest.temperature_valid,true);assert.equal(s.latest.pressure_valid,false);assert.equal(s.latest.pressure_mmhg,null);assert.equal(s.history[0].pressure_mmhg,null);
  await put({temperature_valid:true,humidity_valid:true,pressure_valid:true,pressure_mmhg:520,pressure_suspect:true});await role('anon');s=await pub(60);assert.equal(s.latest.pressure_mmhg,520);assert.equal(s.latest.pressure_suspect,true);
  await put({sensor_valid:false,temperature_valid:false,humidity_valid:true,pressure_valid:true,temperature:null,humidity:43,pressure_mmhg:521});await role('anon');s=await pub(60);assert.equal(s.latest.temperature,null);assert.equal(s.latest.humidity,43);assert.equal(s.history.at(-1).temperature,null);assert.equal(s.history.at(-1).pressure_mmhg,521);
  for(const period of [30,60,180,360,720,1440])assert.ok((await pub(period)).history.length<=1441);
  for(const period of [null,1,13,999999])await assert.rejects(pub(period));
  for(const sql of ['select * from mayak_weather_state','select * from mayak_weather_samples','select * from mayak_private.weather_keys','select mayak_weather_get(60)',`select mayak_weather_ingest('${hash}','{}')`])await assert.rejects(db.exec(sql));
  const publicKeys=Object.keys(s.latest);for(const field of ['rssi','firmware','boot_id','sequence','token_hash'])assert.equal(publicKeys.includes(field),false);
  await role('authenticated');assert.equal((await db.query('select mayak_weather_get(60) r')).rows[0].r.latest.pressure_mmhg,521);
  await put({firmware:'1.5.0',temperature:24.5,humidity:30});await role('anon');s=await pub(60);
  assert.equal(s.latest.temperature,24.5);assert.equal(s.latest.humidity,30);assert.equal(s.latest.pressure_valid,false);assert.equal(s.latest.pressure_mmhg,null);assert.equal(s.history.at(-1).pressure_mmhg,null);
  assert.ok(s.history.some(p=>p.pressure_mmhg===520)); // Возврат не стирает предыдущую историю.
  await assert.rejects(put({pressure_valid:true,pressure_mmhg:null}));await assert.rejects(put({sensor_valid:true,temperature_valid:false}));await assert.rejects(put({pressure_valid:'true',pressure_mmhg:520}));
 }finally{await db.close();}
});
test('Возврат: усреднённая температура не смешивается со старым датчиком, влажность и исходная история сохранены',async()=>{
 const text=fs.readFileSync(path.join(root,'js/weather-model.js'),'utf8'),m=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'));
 const [from,to]=m.AVERAGED_TEMPERATURE_INTERVAL;
 const input=[from-1000,from,to-1000,to].map(time=>({time:new Date(time).toISOString(),temperature:24,humidity:30}));
 const result=m.oldSensorHistory(input);assert.deepEqual(result.map(p=>p.temperature),[24,null,null,24]);assert.deepEqual(result.map(p=>p.humidity),[30,30,30,30]);assert.deepEqual(input.map(p=>p.temperature),[24,24,24,24]);
 assert.deepEqual(m.oldSensorHistory(null),[]);assert.equal(result[0],input[0]);assert.equal(result[3],input[3]);
 assert.equal(fs.readFileSync(path.join(root,'meteo/weather-model.js'),'utf8'),text);
});
test('Приём: проверка каждого канала, старые пакеты и невозможность подмены пропусков нулём',async()=>{
 const {transformSync}=req('esbuild'),code=transformSync(fs.readFileSync(path.join(root,'supabase/functions/weather-ingest/index.ts'),'utf8'),{loader:'ts',format:'cjs'}).code;
 const c={exports:{},module:{exports:{}},Deno:{env:{get:()=>''},serve(){}}};c.module.exports=c.exports;vm.runInNewContext(code,c);const validate=c.module.exports.validate;
 const p={station_id:'astrakhan-lit',boot_id:'00000000-0000-4000-8000-000000000001',sequence:1,measured_at:new Date().toISOString(),sensor_valid:true,temperature:26,humidity:42,rssi:-55,firmware:'1.6.0'};
 assert.equal(validate(p).pressure_mmhg,null);
 let v=validate({...p,sensor_valid:false,temperature_valid:false,humidity_valid:true,pressure_valid:true,temperature:0,pressure_mmhg:520,pressure_suspect:true});assert.equal(v.temperature,null);assert.equal(v.humidity,42);assert.equal(v.pressure_mmhg,520);
 for(const patch of [{pressure_valid:true,pressure_mmhg:null},{pressure_valid:true,pressure_mmhg:0},{pressure_valid:true,pressure_mmhg:1001},{pressure_valid:true,pressure_mmhg:'520'},{humidity_valid:null},{pressure_valid:'true'},{temperature_valid:false}])assert.throws(()=>validate({...p,...patch}));
});
test('Графики: индивидуальные выборки, собственные шкалы, разрывы и постоянное давление',async()=>{
 const src=fs.readFileSync(path.join(root,'js/weather-model.js'),'utf8'),m=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64')),now=Date.now();
 const data=[{time:new Date(now-180000).toISOString(),temperature:20,humidity:40,pressure_mmhg:520},{time:new Date(now-120000).toISOString(),temperature:null,humidity:41,pressure_mmhg:520},{time:new Date(now-60000).toISOString(),temperature:21,humidity:null,pressure_mmhg:null},{time:new Date(now).toISOString(),temperature:22,humidity:42,pressure_mmhg:520}];
 for(const [key,n]of [['temperature',3],['humidity',3],['pressure_mmhg',3]]){const p=m.series(data,now,30,key);assert.equal(p.length,n);const scale=m.chartScale(p,key);assert.ok(scale.high>scale.low);const d=m.chartPath(p,key,now,30,scale);assert.equal((d.match(/M/g)||[]).length,2);assert.equal(d.includes('NaN'),false);}
 assert.equal(m.channelValid({sensor_valid:false,humidity_valid:true,humidity:42},'humidity'),true);assert.equal(m.channelValid({sensor_valid:true,pressure_mmhg:520},'pressure_mmhg'),false);
});
