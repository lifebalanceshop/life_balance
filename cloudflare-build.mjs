import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const read=f=>fs.readFileSync(f,'utf8')
const window={}
vm.runInNewContext(read('public/catalog.js'),{window})
assert(window.LB_PRODUCTS?.length)
let code=read('worker/index.js').split('export default')[0]
assert(code.includes('async function api('))
code=code.replace(/ const admin=!![^\n]+/,' const admin=env.authorized')
 .replace("!h.get('oai-authenticated-user-id')","!admin")
assert(!code.includes('oai-authenticated'))
code+='\nconst catalog='+JSON.stringify(window.LB_PRODUCTS)+'\n'
code+=String.raw`
async function allowed(req,env){
 const secret=env.LB_ADMIN_PASSWORD
 if(!secret||!/^[!-~]{20,128}$/.test(secret))return false
 const received=req.headers.get('authorization')||''
 if(!received.startsWith('Basic ')||received.length>256)return false
 const expected='Basic '+btoa('admin:'+secret)
 const digest=s=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
 const a=new Uint8Array(await digest(expected)), b=new Uint8Array(await digest(received))
 let diff=0
 for(let i=0;i<a.length;i++)diff|=a[i]^b[i]
 return diff===0
}
export default {async fetch(req,env){
 try{
  const u=new URL(req.url)
  if(u.protocol!=='https:')return new Response('HTTPS required',{status:403})
  const authorized=await allowed(req,env)
  if(u.pathname==='/admin/' )return Response.redirect(u.origin+'/admin',302)
  if((u.pathname==='/admin'||u.pathname==='/api/admin')&&!authorized)
   return new Response('Требуется вход администратора',{status:401,headers:{...headers,'www-authenticate':'Basic realm="Life.Balance", charset="UTF-8"'}})
  if(u.pathname.startsWith('/api/')){
   if(!env.BUCKET||!/^[!-~]{20,128}$/.test(env.LB_ADMIN_PASSWORD||''))return fail(503)
   return await api(req,{BUCKET:env.BUCKET,authorized},u)
  }
  if(!['GET','HEAD'].includes(req.method))return fail(400)
  if(u.pathname==='/')u.pathname='/index.html'
  if(['/admin','/pay'].includes(u.pathname))u.pathname='/pay.html'
  const asset=await env.ASSETS.fetch(new Request(u,{method:req.method}))
  const response=new Response(asset.body,asset)
  for(const [k,v] of Object.entries(headers))response.headers.set(k,v)
  if(/\.(webp|woff2)$/.test(u.pathname))response.headers.set('cache-control','public,max-age=86400')
  return response
 }catch{return fail(503)}
}}
`
fs.mkdirSync('cf-output',{recursive:true})
fs.cpSync('public','cf-output/assets',{recursive:true})
fs.writeFileSync('cf-output/assets/pay.js',read('public/pay.js').replace('/signin-with-chatgpt?return_to=%2Fadmin','/admin').replace('Войти через ChatGPT','Войти снова').replace('авторизуйтесь через ChatGPT','войдите под учётной записью администратора'))
fs.writeFileSync('cf-output/index.mjs',code)
