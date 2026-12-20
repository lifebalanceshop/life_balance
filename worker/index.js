const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'"}
const json=(v,status=200)=>Response.json(v,{status,headers})
const fail=(s=400)=>json({error:({400:'Проверьте данные заказа.',403:'Нет доступа.',404:'Заказ не найден.',409:'Статус изменился. Обновите страницу.',413:'Слишком большой файл.',429:'Слишком много запросов. Повторите позже.',503:'Сервис временно недоступен. Повторите позже.'})[s]},s)
const uuid=()=>crypto.randomUUID().replaceAll('-','')
const redacted=({token,receipt,...o})=>o
async function api(req,env,u){
 const db=env.BUCKET, h=req.headers, path=u.pathname.slice(5)
 const admin=!!(h.get('oai-authenticated-user-id') && env.LB_ADMIN_EMAIL && h.get('oai-authenticated-user-email')?.toLowerCase()===env.LB_ADMIN_EMAIL.toLowerCase())
 const post=req.method==='POST'
 if(post && (h.get('origin')!==u.origin || h.get('x-lb')!=='1'))return fail(403)
 if(!post && req.method!=='GET')return fail()
 if(path==='admin'&&!post){
  if(!admin)return json({login:!h.get('oai-authenticated-user-id')},403)
  const page=await db.list({prefix:'order/',limit:50,cursor:u.searchParams.get('cursor')||undefined,include:['customMetadata']})
  return json({orders:page.objects.map(x=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(x.customMetadata.summary),c=>c.charCodeAt(0))))),cursor:page.truncated?page.cursor:null})
 }
 if(post && (!h.get('content-length')||Number(h.get('content-length'))>(path.endsWith('/receipt')?2100000:4096)))return fail(413)
 if(post && path==='orders'){
  const items=await req.json().catch(()=>null)
  if(!Array.isArray(items)||!items.length||items.length>catalog.length||new Set(items.map(x=>x?.id)).size!==items.length)return fail()
  const lines=[]
  for(const item of items){
   const p=catalog.find(x=>x.id===item?.id)
   if(!p||!Number.isFinite(p.price)||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>99)return fail()
   lines.push({title:p.title,qty:item.quantity,price:p.price})
  }
  const ip=h.get('cf-connecting-ip')
  if(ip){
   const rate='limit/'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip)))).join('-')
   const prev=await db.get(rate)
   if(prev && Date.now()-Number(await prev.text())<10000)return fail(429)
   if(!await db.put(rate,String(Date.now()),{onlyIf:prev?{etagMatches:prev.etag}:{etagDoesNotMatch:'*'}}))return fail(429)
  }
  const id=(9999999999999-Date.now())+'-'+uuid().slice(0,12)
  const o={id,token:uuid(),lines,status:'request',total:lines.reduce((s,l)=>s+l.qty*l.price,0),created:Date.now(),revision:0}
  const saved=await db.put('order/'+id,JSON.stringify(o),{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{summary:btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(redacted(o)))))}})
  return saved?json(o):fail(409)
 }
 const match=path.match(/^orders\/(\d{13}-[a-f0-9]{12})(?:\/(receipt|issue|approve|reject))?$/)
 if(!match)return fail(404)
 const [,id,action]=match,key='order/'+id
 if(action && action!=='receipt'&&!admin)return fail(403)
 const obj=await db.get(key)
 if(!obj)return fail(404)
 const o=await obj.json(), owner=h.get('x-order-key')===o.token
 if(!owner&&!admin)return fail(403)
 if(!post){
  if(!action)return json(redacted(o))
  if(!admin||action!=='receipt'||!o.receipt)return fail(403)
  const image=await db.get(o.receipt)
  return image?new Response(image.body,{headers:{...headers,'content-type':'image/jpeg'}}):fail(404)
 }
 if(h.get('x-revision')!==String(o.revision))return fail(409)
 let added,remove
 if(action==='receipt'&&owner&&['payment','rejected'].includes(o.status)){
  const data=new Uint8Array(await req.arrayBuffer())
  if(h.get('content-type')!=='image/jpeg'||data.length<128||data.length>2100000||data[0]!==255||data[1]!==216||data[2]!==255||data.at(-2)!==255||data.at(-1)!==217)return fail()
  added='proof/'+uuid()
  await db.put(added,data)
  o.receipt=added
  o.status='review'
 }else if(admin&&action==='issue'&&o.status==='request'){
  const fee=(await req.json().catch(()=>null))?.delivery
  if(!Number.isInteger(fee)||fee<0||fee>100000)return fail()
  o.delivery=fee
  o.status='payment'
 }else if(admin&&o.status==='review'&&['approve','reject'].includes(action)){
  o.status=action==='approve'?'paid':'rejected'
  remove=o.receipt
  delete o.receipt
 }else return fail(409)
 o.revision++
 const result=await db.put(key,JSON.stringify(o),{onlyIf:{etagMatches:obj.etag},customMetadata:{summary:btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(redacted(o)))))}})
 if(!result){if(added)await db.delete(added);return fail(409)}
 if(remove)await db.delete(remove)
 return json(redacted(o))
}
export default {async fetch(req,env){
 try{
  const u=new URL(req.url)
  if(u.pathname.startsWith('/api/'))return await api(req,env,u)
  const path=({'/':'/index.html','/admin':'/pay.html','/pay':'/pay.html'})[u.pathname]||u.pathname
  if(!Object.hasOwn(files,path))return new Response('Страница не найдена',{status:404})
  const mime={html:'text/html; charset=utf-8',js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',webp:'image/webp',woff2:'font/woff2'}[path.split('.').pop()]||'text/plain'
  return new Response(Uint8Array.from(atob(files[path]),c=>c.charCodeAt(0)),{headers:{...headers,'content-type':mime,'cache-control':/webp|woff2/.test(mime)?'public,max-age=86400':'no-cache'}})
 }catch{return fail(503)}
}}
