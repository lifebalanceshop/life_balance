import app from '../dist/server/index.js'
import assert from 'node:assert/strict'
const store=new Map(),env={LB_ADMIN_EMAIL:'admin@example.org',BUCKET:{
 async put(key,v,opt={}){
 const old=store.get(key), cond=opt.onlyIf
 if(cond&&(cond.etagMatches&&old?.etag!==cond.etagMatches||cond.etagDoesNotMatch&&old))return null
 const record={etag:crypto.randomUUID(),customMetadata:opt.customMetadata,body:v,json:()=>JSON.parse(v),text:()=>v}
 store.set(key,record);return record
 },get:k=>store.get(k),delete:k=>store.delete(k),list:({prefix})=>({objects:[...store].filter(([k])=>k.startsWith(prefix)).map(([,o])=>o)})}}
const origin='https://example.org'
function run(path,body,admin=false,token='',rev=0){
 const headers={origin,'x-order-key':token,'x-lb':'1','x-revision':rev}
 if(admin)Object.assign(headers,{'oai-authenticated-user-id':'user','oai-authenticated-user-email':env.LB_ADMIN_EMAIL})
 if(body!==undefined){
 headers['content-type']=body instanceof Uint8Array?'image/jpeg':'application/json'
 if(!(body instanceof Uint8Array))body=JSON.stringify(body)
 headers['content-length']=Buffer.byteLength(body)
 }
 return app.fetch(new Request(origin+path,{headers,method:body===undefined?'GET':'POST',body}),env)
}
for(const p of ['/','/app.js','/pay','/admin','/images/garmin-main.webp','/style.css'])assert.equal((await run(p)).status,200)
assert.equal((await run('/api/admin')).status,403)
const order=await (await run('/api/orders',[{id:'garmin',quantity:2,price:1}])).json()
assert.equal(order.total,11800)
const p='/api/orders/'+order.id,t=order.token
assert.equal((await run(p)).status,403)
assert.equal((await run(p+'/approve',{},false,t)).status,403)
assert.equal((await run(p+'/issue',{delivery:300},true)).status,200)
const proof=new Uint8Array(256);proof.set([255,216,255]);proof.set([255,217],254)
for(const rev of [1,3]){
 assert.equal((await run(p+'/receipt',proof,false,t,rev)).status,200)
 assert.equal((await run(p+'/receipt',undefined,false,t)).status,403)
 assert.equal((await run(p+'/receipt',undefined,true)).status,200)
 const list=await (await run('/api/admin',undefined,true)).json()
 assert.equal(list.orders[0].status,'review')
 assert.equal(list.orders[0].token,undefined)
 assert.equal((await run(p+(rev===1?'/reject':'/approve'),{},true,'',rev+1)).status,200)
 assert.equal((await run(p+'/receipt',undefined,true)).status,403)
}
assert.equal((await (await run(p,undefined,false,t)).json()).status,'paid')
assert.equal((await run(p+'/reject',{},true,'',4)).status,409)
assert.equal(store.size,1)
console.log('OK')
