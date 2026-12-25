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
code=code.replaceAll('2100000','1500000').replace("'referrer-policy':'no-referrer'","'referrer-policy':'same-origin'")
code+='\nconst catalog='+JSON.stringify(window.LB_PRODUCTS)+'\n'
code+=String.raw`
let ready
async function storage(db){
 if(!ready)await db.prepare('CREATE TABLE IF NOT EXISTS lb_items (k TEXT PRIMARY KEY, v BLOB NOT NULL, tag TEXT NOT NULL, summary TEXT)').run()
 ready=true
 return {
 async get(k){
   const row=await db.prepare('SELECT v,tag FROM lb_items WHERE k=?').bind(k).first()
   if(!row)return null
   return {etag:row.tag,body:typeof row.v==='string'?row.v:new Uint8Array(row.v),json:()=>JSON.parse(row.v),text:()=>row.v}
 },
 async put(k,v,opt={}){
   const tag=crypto.randomUUID(),summary=opt.customMetadata?.summary||null
   const val=typeof v==='string'?v:v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength)
   const stmt=opt.onlyIf?.etagMatches?
    db.prepare('UPDATE lb_items SET v=?,tag=?,summary=? WHERE k=? AND tag=?').bind(val,tag,summary,k,opt.onlyIf.etagMatches):
    db.prepare('INSERT OR IGNORE INTO lb_items(k,v,tag,summary) VALUES (?,?,?,?)').bind(k,val,tag,summary)
   return (await stmt.run()).meta.changes?{etag:tag}:null
 },
 async delete(k){await db.prepare('DELETE FROM lb_items WHERE k=?').bind(k).run()},
 async list({cursor,limit}){
   const {results}=await db.prepare("SELECT k,summary FROM lb_items WHERE k>? AND k<'order0' AND summary IS NOT NULL ORDER BY k LIMIT ?").bind(cursor||'order/',limit+1).all()
   return {objects:results.slice(0,limit).map(r=>({customMetadata:{summary:r.summary}})),truncated:results.length>limit,cursor:results[limit-1]?.k}
 }
 }
}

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
async function notifyNewOrder(response,env){
 try{
  const o=await response.json()
  if(!/^\d{13}-[a-f0-9]{12}$/.test(o.id)||!Number.isFinite(o.total)||o.status!=='request')return
  const amount=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(o.total)
  const message={chat_id:env.LB_NOTIFY_CHAT_ID,text:'Новый заказ Life.Balance\n№ '+o.id+'\nСумма товаров: '+amount+'\nСтатус: ожидает согласования',reply_markup:{inline_keyboard:[[{text:'Открыть админ-панель',url:'https://life-balance.aliexpressgoods1.workers.dev/admin'}]]}}
  const result=await fetch('https://api.telegram.org/bot'+env.LB_NOTIFY_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message),signal:AbortSignal.timeout(10000)})
  if(!result.ok||!(await result.json()).ok)console.warn('Order notification unsuccessful')
 }catch{console.warn('Order notification unavailable')}
}
export default {async fetch(req,env,ctx){
 try{
  const u=new URL(req.url)
  if(u.protocol!=='https:')return new Response('HTTPS required',{status:403})
  const authorized=await allowed(req,env)
  if(u.pathname==='/admin/' )return Response.redirect(u.origin+'/admin',302)
  if((u.pathname==='/admin'||u.pathname==='/api/admin')&&!authorized)
   return new Response('Требуется вход администратора',{status:401,headers:{...headers,'www-authenticate':'Basic realm="Life.Balance", charset="UTF-8"'}})
  if(u.pathname.startsWith('/api/')){
   if(!env.DB||!/^[!-~]{20,128}$/.test(env.LB_ADMIN_PASSWORD||''))return fail(503)
   const response=await api(req,{BUCKET:await storage(env.DB),authorized},u)
   if(req.method==='POST'&&u.pathname==='/api/orders'&&response.ok&&ctx&&env.LB_NOTIFY_BOT_TOKEN&&/^[1-9][0-9]{0,15}$/.test(env.LB_NOTIFY_CHAT_ID||'')){
    const copy=response.clone()
    ctx.waitUntil(notifyNewOrder(copy,env))
   }
   return response
  }
  if(!['GET','HEAD'].includes(req.method))return fail(400)
  if(['/','/catalog','/delivery','/payment','/contacts','/help','/selection'].includes(u.pathname))u.pathname='/index.html'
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
fs.writeFileSync('cf-output/assets/pay.js',read('public/pay.js').replaceAll('2100000','1500000').replace('/signin-with-chatgpt?return_to=%2Fadmin','/admin').replace('Войти через ChatGPT','Войти снова').replace('авторизуйтесь через ChatGPT','войдите под учётной записью администратора'))
fs.writeFileSync('cf-output/index.mjs',code)

fs.writeFileSync('cf-output/assets/pay.html',read('public/pay.html').replace('content="no-referrer"','content="same-origin"'))


// Technical SEO: generated assets, with the checkout and database unchanged.
// Update this single origin when the store moves to a custom domain.
const seoOrigin = 'https://life-balance.aliexpressgoods1.workers.dev'
const seoDir = 'cf-output/assets'
const seoTitle = 'Life.Balance — электроника, смарт-часы и техника для дома'
const seoDescription = 'Life.Balance: каталог электроники и техники для дома и ухода. Характеристики моделей, условия заказа и доставка СДЭК.'
const seoHome = seoOrigin + '/'
const seoIndexPath = seoDir + '/index.html'
const seoIndex = read(seoIndexPath)
  .replace(/<title>[^<]*<\/title>/, '<title>' + seoTitle + '</title>')
  .replace(/<meta name="description" content="[^"]*">/, '<meta name="description" content="' + seoDescription + '">')
  .replace('</head>', [
    '<link rel="canonical" href="' + seoHome + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Life.Balance">',
    '<meta property="og:locale" content="ru_RU">',
    '<meta property="og:title" content="' + seoTitle + '">',
    '<meta property="og:description" content="' + seoDescription + '">',
    '<meta property="og:url" content="' + seoHome + '">',
    '<script type="application/ld+json">' + JSON.stringify({'@context':'https://schema.org','@type':'WebSite',name:'Life.Balance',url:seoHome,inLanguage:'ru'}) + '</script>',
    '</head>'
  ].join('\n  '))
fs.writeFileSync(seoIndexPath, seoIndex)
const seoPayPath = seoDir + '/pay.html'
fs.writeFileSync(seoPayPath, read(seoPayPath).replace('</head>', '<meta name="robots" content="noindex,nofollow">\n</head>'))
fs.writeFileSync(seoDir + '/robots.txt', 'User-agent: *\nDisallow: /api/\nSitemap: ' + seoOrigin + '/sitemap.xml\n')
fs.writeFileSync(seoDir + '/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>' + seoHome + '</loc></url>\n</urlset>\n')

// Direct Telegram Mini App links: preserve the existing shop and checkout.
fs.writeFileSync(seoDir + "/telegram-navigation.js", "(() => {\n  const aliases = {catalog:'catalog',delivery:'delivery',payment:'delivery',contacts:'contacts',help:'contacts',selection:'selection'};\n  const url = new URL(location.href);\n  const requested = url.pathname.replace(/^\\/|\\/$/g,'') || url.searchParams.get('view') || url.hash.slice(1);\n  if (!Object.hasOwn(aliases,requested)) return;\n  const targetId = aliases[requested];\n  let touched = false;\n  const stop = () => { touched = true; };\n  for (const type of ['touchstart','wheel','pointerdown','keydown']) window.addEventListener(type,stop,{once:true,passive:true});\n  function jump() {\n    if (touched) return;\n    const target = document.getElementById(targetId);\n    if (!target) return;\n    target.scrollIntoView({block:'start',behavior:'instant'});\n  }\n  function ready() {\n    requestAnimationFrame(jump);\n    setTimeout(jump,150);\n    setTimeout(jump,600);\n  }\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',ready,{once:true}); else ready();\n  if (document.readyState !== 'complete') window.addEventListener('load',jump,{once:true});\n})();\n")
fs.writeFileSync(seoIndexPath, read(seoIndexPath).replace("</head>", '<script defer src="/telegram-navigation.js"></script>\n</head>'))
