const fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
const IDS=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004'];
async function database(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
 await db.exec(fs.readFileSync('supabase/migrations/202611160001_cloud.sql','utf8'));
 const sql=fs.existsSync('test-results/battleship-schema.sql')?fs.readFileSync('test-results/battleship-schema.sql','utf8'):fs.readFileSync(fs.readdirSync('supabase/migrations').filter(n=>n.endsWith('_battleship.sql')).map(n=>'supabase/migrations/'+n).at(-1),'utf8');
 await db.exec(sql);
 for(let i=0;i<IDS.length;i++)await db.query('insert into auth.users values($1)',[IDS[i]]);
 for(let i=0;i<3;i++)await db.query('insert into mayak_members(id,name) values($1,$2)',[IDS[i],['Роман Тест','Екатерина Тест','Третий Тест'][i]]);
 let queue=Promise.resolve();
 const as=(id,fn)=>{const task=queue.then(async()=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await db.exec('set role '+(id?'authenticated':'anon'));try{return await fn();}finally{await db.exec('reset role');}});queue=task.catch(()=>{});return task;};
 const call=(id,action,game=null,data={})=>as(id,async()=>(await db.query('select public.mayak_battle($1,$2,$3) r',[action,game,JSON.stringify(data)])).rows[0].r);
 return {db,as,call};
}
module.exports={database,IDS};
