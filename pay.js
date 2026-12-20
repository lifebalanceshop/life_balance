const admin=location.pathname==='/admin', box=document.querySelector('#orders'),notice=document.querySelector('#notice')
const status={request:'Ожидает согласования',payment:'Ожидает оплаты',review:'На проверке',paid:'Оплата подтверждена',rejected:'Нужна новая квитанция'}
const rub=n=>n.toLocaleString('ru-RU')+' ₽'
const number=o=>o.id.split('-')[1].toUpperCase()
const key=location.hash.slice(1)
const [id,token]=key.split('.')
const valid=k=>/^\d{13}-[a-f0-9]{12}\.[a-f0-9]{32}$/.test(k)
const report=e=>notice.textContent=e.message||'Обновите страницу'
const btn=(act,title,main=false)=>'<button class="button button-'+(main?'accent':'outline')+'" data-do="'+act+'">'+title+'</button>'
const link=(url,title)=>'<a class="button button-accent" target="_blank" rel="noopener noreferrer" href="'+url+'">'+title+'</a>'
let current, cursor, busy=false, serial=0
async function api(path,auth,body,revision){
 const headers={'X-LB':'1'}
 if(auth)headers['X-Order-Key']=auth
 const opts={headers,cache:'no-store'}
 if(body!==undefined){
  opts.method='POST';headers['X-Revision']=revision
  const jpg=body instanceof Blob
  headers['Content-Type']=jpg?'image/jpeg':'application/json'
  opts.body=jpg?body:JSON.stringify(body)
 }
 const r=await fetch('/api/'+path,opts),data=await r.json()
 if(!r.ok)throw Error(data.login?'Для входа в панель авторизуйтесь через ChatGPT.':data.error||'Доступ разрешён только администратору магазина.')
 return data
}
function details(o){
 return '<div class="pair"><b>№ '+number(o)+'</b><small>'+new Date(o.created).toLocaleString('ru-RU')+'</small></div><h2><em>'+status[o.status]+'</em></h2>'+
 (admin?'':'<div class="steps">'+['Запрос','Оплата','Проверка','Готово'].map((s,i)=>'<span class="'+(i<=({request:0,payment:1,rejected:1,review:2,paid:3})[o.status]?'on':'')+'">'+s+'</span>').join('')+'</div>')+
 o.lines.map(l=>'<p class="pair">'+l.title+' × '+l.qty+'<small>'+rub(l.qty*l.price)+'</small></p>').join('')+
 '<hr><div class="pair">СДЭК<small>'+(o.status==='request'?'Уточняется':rub(o.delivery))+'</small></div><p class="pair">'+(o.status==='request'?'Без доставки':'Итого')+'<strong>'+rub(o.total+(o.delivery||0))+'</strong></p>'
}
function customer(o){
 const message=encodeURIComponent('Здравствуйте! Заказ № '+number(o)+'. '+o.lines.map(l=>l.title+' × '+l.qty).join(', ')+'. Прошу подтвердить наличие, стоимость доставки и прислать реквизиты. Мой город — ')
 let ui=''
 if(o.status==='request')ui='<p>Откройте чат, допишите город и отправьте сообщение. Менеджер подтвердит наличие и сумму с доставкой, затем пришлёт реквизиты. До подтверждения ничего переводить не нужно.</p>'+link('https://t.me/'+LB_CONTACTS.telegram+'?text='+message,'Запросить в Telegram')+link('https://wa.me/'+LB_CONTACTS.whatsapp+'?text='+message,'Запросить в WhatsApp')
 if(['payment','rejected'].includes(o.status))ui='<p>'+(o.status==='rejected'?'Платёж пока не подтверждён. Уточните причину у менеджера. Не платите повторно.':'Сверьте сумму с менеджером и оплатите по реквизитам из переписки.')+'</p><a href="https://t.me/'+LB_CONTACTS.telegram+'" target="_blank" rel="noreferrer">Связаться с менеджером</a><h2>Квитанция об оплате</h2><p>Оставьте видимыми сумму, дату и номер операции. Скройте персональные данные, номера карт и остаток на счёте. Файл доступен менеджеру до решения.</p><label>Фото или скриншот JPG, PNG, WebP до 8 МБ<input type="file" accept="image/jpeg,image/png,image/webp"></label>'+btn('receipt','Отправить на проверку',true)
 if(o.status==='review')ui='<p>Квитанция получена. Менеджер сверит поступление денег. Статус обновится автоматически.</p>'
 if(o.status==='paid')ui='<p>Спасибо за покупку! Менеджер подтвердил получение денег. Детали отправки уточните в переписке.</p>'+link('/#catalog','Вернуться в каталог')
 return '<h1>Ваш заказ</h1><article data-id="'+o.id+'">'+details(o)+ui+btn('copy','Скопировать номер заказа')+btn('private','Скопировать личную ссылку')+'<small>Сохраните ссылку для просмотра статуса. Не пересылайте её другим людям.</small></article>'+btn('reload','Обновить статус')
}
function manage(o){
 let ui=''
 if(o.status==='request')ui='<label>Доставка, ₽<input type="number" min="0" max="100000" step="1" required></label><p>Сверьте номер с запросом в чате. Сообщите покупателю итог и реквизиты в переписке.</p>'+btn('issue','Открыть этап оплаты',true)
 if(o.status==='review')ui='<img alt="Квитанция" loading="lazy" src="/api/orders/'+o.id+'/receipt"><p>Проверьте сумму и фактическое поступление в банке. После решения квитанция удалится.</p>'+btn('approve','Подтвердить поступление',true)+btn('reject','Запросить другую квитанцию')
 return '<article data-id="'+o.id+'" data-rev="'+o.revision+'">'+details(o)+ui+'</article>'
}
async function load(more=false){
 const n=++serial
 if(admin){
  const data=await api('admin'+(more?'?cursor='+encodeURIComponent(cursor):''))
  cursor=data.cursor
  if(!more)box.innerHTML='<h1>Заказы магазина</h1>'+btn('reload','Обновить список')+(data.orders.length?'':'<p>Заказов пока нет.</p>')
  box.querySelector('[data-do="more"]')?.remove()
  box.insertAdjacentHTML('beforeend',data.orders.map(manage).join('')+(cursor?btn('more','Показать ещё'):''))
 }else if(valid(key)){
  const o=await api('orders/'+id,token)
  if(serial!==n||current?.revision===o.revision)return
  current=o;box.innerHTML=customer(o)
  try{localStorage.setItem('lb-key-'+id,key)}catch{}
 }else{
  let keys=[]
  try{keys=Object.keys(localStorage).filter(k=>k.startsWith('lb-key-')).map(k=>localStorage.getItem(k)).filter(valid).sort()}catch{}
  box.innerHTML='<h1>Мои заказы</h1><p>Заказы, сохранённые в этом браузере</p>'+(keys.map(k=>'<a class="button button-outline" href="/pay#'+k+'">Заказ № '+number({id:k})+' →</a>').join('')||'<p>Здесь пока нет заказов. Откройте личную ссылку или выберите товар в каталоге.</p>')
 }
}
async function image(file){
 if(!file||file.size>8388608||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Выберите фото до 8 МБ.')
 const b=await createImageBitmap(file),c=document.createElement('canvas'),k=Math.min(1,2000/Math.max(b.width,b.height))
 c.width=b.width*k;c.height=b.height*k
 const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(b,0,0,c.width,c.height);b.close()
 const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.87))
 if(!blob||blob.size>2100000)throw Error('Сделайте скриншот меньшего размера.')
 return blob
}
box.onclick=async e=>{
 const b=e.target.closest('button')
 if(!b||busy)return
 const a=b.dataset.do,el=b.closest('article')
 busy=true;b.disabled=true;notice.textContent=''
 try{
  if(a==='reload'||a==='more')return await load(a==='more')
  if(['copy','private'].includes(a)){
   const text=a==='copy'?number(current):location.href
   try{await navigator.clipboard.writeText(text);notice.textContent='Скопировано'}catch{prompt('Скопируйте текст',text)}
   return
  }
  let data={}
  if(a==='issue'){
   const input=el.querySelector('input')
   if(!input.reportValidity())return
   data.delivery=input.valueAsNumber
  }
  if(a==='receipt')data=await image(el.querySelector('input').files[0])
  if(['approve','reject'].includes(a)&&!confirm(a==='approve'?'Деньги поступили на счёт в полном объёме?':'Отклонить квитанцию и запросить новую?'))return
  await api('orders/'+el.dataset.id+'/'+a,admin?null:token,data,admin?el.dataset.rev:current.revision)
  if(admin&&a!=='issue'){el.querySelector('img')?.remove()}
  await load()
  notice.textContent='Статус обновлён'
 }catch(err){report(err)}finally{busy=false;b.disabled=false}
}
window.addEventListener('hashchange',()=>location.reload())
load().catch(err=>{report(err);box.innerHTML=admin?'<h1>Панель магазина</h1><a class="button button-accent" target="_top" href="/signin-with-chatgpt?return_to=%2Fadmin">Войти через ChatGPT</a>':'<a href="/pay">Вернуться к заказам</a>'})
if(!admin&&valid(key))setInterval(()=>{if(!document.hidden&&!busy&&current?.status!=='paid')load().catch(report)},15000)
