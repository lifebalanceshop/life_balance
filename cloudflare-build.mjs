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


// Product pages generated from the same catalog as order pricing.
const productMeta={
 dryer:{slug:'hair-dryer',name:'Фен с четырьмя насадками',description:'Фен для сушки и укладки волос с четырьмя магнитными насадками и регулировкой температуры.',images:['images/dryer-overview.webp','images/dryer-attachments.webp']},
 vacuum:{slug:'vacuum',name:'Беспроводной вертикальный пылесос',description:'Беспроводной пылесос для уборки дома с шестью насадками. Заявленное время работы — до 60 минут.',images:['images/vacuum-floorhead.webp','images/vacuum-attachments.webp']},
 garmin:{slug:'tactical-watch',name:'Круглые смарт-часы 51 мм',description:'Круглые смарт-часы с крупным экраном, Bluetooth и силиконовым ремешком.',images:['images/garmin-closeup.webp']},
 glasses:{slug:'sunglasses',name:'Смарт-очки с камерой и зарядным кейсом',description:'Смарт-очки для фото и видео от первого лица, заявленная съёмка Full HD и зарядный кейс.',images:['images/glasses-main.webp']},
 ultra:{slug:'smartwatch',name:'Смарт-часы с экраном 2,02 дюйма',description:'Смарт-часы с крупным прямоугольным экраном и подключением по Bluetooth.',images:['images/ultra-details.webp']}
}
const productPages=window.LB_PRODUCTS.map(p=>{
 const m=productMeta[p.id]; assert(m,'Missing product metadata: '+p.id); assert(Number.isFinite(p.price)&&p.price>0,'Missing price: '+p.id)
 for(const image of m.images)assert(fs.existsSync(seoDir+'/'+image),'Missing image: '+image)
 return {...m,id:p.id,price:p.price,specs:p.specs||[],category:p.category,availability:'InStock'}
})
const productSlugs=Object.fromEntries(productPages.map(p=>[p.id,p.slug]))
assert(new Set(productPages.map(p=>p.slug)).size===productPages.length)
function renderProductPage(p,origin){
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const url=origin+'/product/'+p.slug, images=p.images.map(i=>new URL('/'+i,origin).href), title=p.name+' — Life.Balance'
 const desc=p.description+' Самостоятельная модель, не оригинальная продукция сторонних брендов.'
 const price=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(p.price)
 const schema=JSON.stringify({'@context':'https://schema.org','@type':'Product',name:p.name,description:desc,image:images,sku:p.id,offers:{'@type':'Offer',url,price:p.price.toFixed(2),priceCurrency:'RUB',availability:'https://schema.org/'+p.availability}}).replace(/</g,'\\u003c')
 const specs=p.specs.map(s=>Array.isArray(s)?'<div><dt>'+esc(s[0])+'</dt><dd>'+esc(s[1])+'</dd></div>':'<div><dd>'+esc(s)+'</dd></div>').join('')
 const gallery=images.map((i,n)=>'<img src="'+esc(i)+'" alt="'+esc(p.name)+(n?' — дополнительное фото':'')+'" '+(n?'loading="lazy"':'fetchpriority="high"')+'>').join('')
 return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#111216"><title>'+esc(title)+'</title><meta name="description" content="'+esc(desc)+'"><link rel="canonical" href="'+esc(url)+'"><meta property="og:type" content="product"><meta property="og:site_name" content="Life.Balance"><meta property="og:locale" content="ru_RU"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(desc)+'"><meta property="og:image" content="'+esc(images[0])+'"><meta property="og:url" content="'+esc(url)+'"><meta property="product:price:amount" content="'+p.price.toFixed(2)+'"><meta property="product:price:currency" content="RUB"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">'+schema+'</script><style>'+ 
 '*{box-sizing:border-box}body{margin:0;background:#111216;color:#f5f5f5;font-family:system-ui,sans-serif;line-height:1.55}a{color:inherit}header{border-bottom:1px solid #2d3036}header div,main,footer{max-width:1160px;margin:auto;padding:24px}header div{display:flex;align-items:center;justify-content:space-between;gap:20px}.brand{font-weight:850;font-size:24px;text-decoration:none;letter-spacing:-1px}.brand span{color:#dcff65}.back{color:#bbbfc5;text-decoration:none}.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:48px;align-items:start;margin-top:24px}.gallery{display:grid;gap:16px}.gallery img{display:block;width:100%;max-height:680px;object-fit:contain;background:#191b20;border:1px solid #30323a;border-radius:20px}.kind{color:#bbbfc5;font-size:14px}h1{font-size:clamp(30px,4vw,52px);line-height:1.12;letter-spacing:-.04em;margin:12px 0 20px}.desc{color:#d0d1d5;font-size:18px}.price{font-size:38px;font-weight:800;margin:22px 0 0}.stock{color:#dcff65;font-weight:650}.action{display:block;text-align:center;text-decoration:none;border-radius:100px;padding:16px 20px;background:#dcff65;color:#171a0e;font-weight:800;margin:20px 0}.action:hover{background:#efffae}.outline{background:transparent;color:#fff;border:1px solid #41444b}.outline:hover{background:#292c33}dl{margin:26px 0}dl div{display:flex;gap:16px;justify-content:space-between;border-bottom:1px solid #30323a;padding:12px 0}dt{color:#babdc4}dd{margin:0;text-align:right}.note,footer{font-size:14px;color:#b0b3ba}footer{border-top:1px solid #30323a;margin-top:50px}@media(max-width:720px){header div,main,footer{padding:18px}.layout{grid-template-columns:1fr;gap:24px;margin-top:12px}.gallery img{max-height:480px}.gallery img:not(:first-child){max-height:260px}.price{font-size:32px}}'+
 '</style></head><body><header><div><a class="brand" href="/">Life<span>.</span>Balance</a><a class="back" href="/">В каталог</a></div></header><main><a class="back" href="/">Главная</a> / '+esc(p.category)+'<div class="layout"><div class="gallery">'+gallery+'</div><article><span class="kind">'+esc(p.category)+'</span><h1>'+esc(p.name)+'</h1><p class="desc">'+esc(desc)+'</p><p class="price">'+esc(price)+'</p><p class="stock">В наличии</p><a class="action" href="/?order='+esc(p.slug)+'#catalog">Оформить заказ</a><p class="note">Заказ оформляется через существующую корзину. Стоимость доставки СДЭК менеджер уточнит по вашему городу. Оплата после согласования.</p><h2>Характеристики</h2><dl>'+specs+'</dl><p class="note">Изображения иллюстрируют модель. Внешний вид и комплектацию уточняйте перед оплатой.</p><a class="action outline" href="/">Вернуться в каталог</a></article></div></main><footer>Life.Balance · Техника для дома и активной жизни</footer></body></html>'
}
const routeMarker="  if(!['GET','HEAD'].includes(req.method))return fail(400)\n"
assert(code.includes(routeMarker),'Product route insertion point missing')
const productRoute=[
 "  if(u.pathname==='/product'||u.pathname.startsWith('/product/')){",
 "   const parts=u.pathname.split('/').filter(Boolean)",
 "   const product=parts.length===2&&productPages.find(p=>p.slug===parts[1])",
 "   if(!product)return new Response('Товар не найден',{status:404,headers:{...headers,'content-type':'text/plain; charset=utf-8'}})",
 "   if(u.pathname!=='/product/'+product.slug)return Response.redirect(productSeoOrigin+'/product/'+product.slug+u.search,301)",
 "   return new Response(req.method==='HEAD'?null:renderProductPage(product,productSeoOrigin),{headers:{...headers,'content-type':'text/html; charset=utf-8','cache-control':'public,max-age=300'}})",
 "  }", ""].join('\n')
code=code.replace(routeMarker,routeMarker+productRoute)
code+='\nconst productSeoOrigin='+JSON.stringify(seoOrigin)+';\nconst productPages='+JSON.stringify(productPages)+';\n'+renderProductPage.toString()+'\n'
fs.writeFileSync('cf-output/index.mjs',code)
const urls=[seoHome,...productPages.map(p=>seoOrigin+'/product/'+p.slug)]
fs.writeFileSync(seoDir+'/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+urls.map(url=>'  <url><loc>'+url+'</loc></url>').join('\n')+'\n</urlset>\n')
const appPath=seoDir+'/app.js'
let productApp=read(appPath)
const contactMarker='  const contacts = window.LB_CONTACTS || {};'
const cardMarker='<p class="product-summary">'+'$'+'{escape(product.subtitle)}</p>'
const initMarker='  setFilters();\n  renderCatalog();\n})();'
assert(productApp.includes(contactMarker)&&productApp.includes(cardMarker)&&productApp.includes(initMarker),'Catalog integration point missing')
productApp=productApp.replace(contactMarker,contactMarker+'\n  const productSlugs = '+JSON.stringify(productSlugs)+';')
productApp=productApp.replace(cardMarker,cardMarker+'\n        <a class="button button-outline" href="/product/'+'$'+'{escape(productSlugs[product.id])}">Подробнее о товаре</a>')
productApp=productApp.replace(initMarker,'  setFilters();\n  renderCatalog();\n  const intent=new URL(location.href);\n  const selectedId=Object.keys(productSlugs).find(id=>productSlugs[id]===intent.searchParams.get("order"));\n  if(selectedId&&productById.has(selectedId)){\n    intent.searchParams.delete("order");\n    history.replaceState(null,"",intent.pathname+intent.search+intent.hash);\n    if(!cart.has(selectedId))setQuantity(selectedId,1);\n    openPanel({name:"cart"});\n  }\n})();')
fs.writeFileSync(appPath,productApp)
const gridMarker='<div id="product-grid" class="product-grid"></div>'
const gridHtml='<div id="product-grid" class="product-grid">'+productPages.map(p=>'<a class="button button-outline" href="/product/'+p.slug+'">'+p.name+'</a>').join('')+'</div>'
const currentIndex=read(seoIndexPath)
assert(currentIndex.includes(gridMarker),'Catalog HTML insertion point missing')
fs.writeFileSync(seoIndexPath,currentIndex.replace(gridMarker,gridHtml))


// Public Pinterest catalog feed (CSV), regenerated from the live store catalog.
const pinterestCsvField = value => '"' + String(value ?? '').replaceAll('"','""') + '"'
const pinterestFeed = [
  ['id','title','description','link','image_link','price','availability','condition'],
  ...productPages.map(p => [p.id,p.name,p.description,seoOrigin+'/product/'+p.slug,seoOrigin+'/'+p.images[0],p.price.toFixed(2)+' RUB','in stock','new'])
].map(row => row.map(pinterestCsvField).join(',')).join('\n') + '\n'
fs.writeFileSync(seoDir+'/pinterest-feed.csv','\uFEFF'+pinterestFeed)
