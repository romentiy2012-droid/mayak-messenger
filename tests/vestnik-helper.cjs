const {buildSync}=require('esbuild'),vm=require('node:vm');
module.exports=function load(name='index'){
 const code=buildSync({entryPoints:[require('node:path').resolve('supabase/functions/vestnik/'+name+'.ts')],tsconfigRaw:{},bundle:true,packages:'external',write:false,platform:'node',format:'cjs',target:'node22'}).outputFiles[0].text;
 const c={module:{exports:{}},exports:{},require,Response,Request,ReadableStream,AbortSignal,TextDecoder,TextEncoder,Uint8Array,URL,Date,Intl,crypto:require('node:crypto').webcrypto,console};
 c.exports=c.module.exports;vm.runInNewContext(code,c);return c.module.exports;
};
