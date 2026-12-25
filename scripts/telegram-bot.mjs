const SHOP = 'https://life-balance.aliexpressgoods1.workers.dev/';
const app = (text, path = '') => ({text, web_app: {url: new URL(path, SHOP).href}});
const reply = (text, ...rows) => ({text, reply_markup: {inline_keyboard: rows}});
const commands = {
  start: reply('Добро пожаловать в Life.Balance! Выберите раздел магазина.', [app('Открыть магазин')], [app('Каталог', '/catalog'), app('Мои заказы', '/pay?view=orders')], [app('Доставка', '/delivery'), app('Оплата', '/payment')], [app('Поддержка', '/contacts')]),
  catalog: reply('Откройте каталог Life.Balance.', [app('Открыть каталог', '/catalog')]),
  orders: reply('Откройте страницу заказов. Для проверки сохраните номер заказа.', [app('Мои заказы', '/pay?view=orders')]),
  delivery: reply('Доставка СДЭК. Стоимость уточняется при согласовании заказа.', [app('Доставка', '/delivery')]),
  payment: reply('Оплата после согласования заказа и доставки. Не переводите деньги до подтверждения.', [app('Проверить оплату заказа', '/pay?view=payment')], [app('Условия оплаты', '/payment')]),
  help: reply('Откройте раздел контактов магазина для связи с поддержкой.', [app('Поддержка', '/contacts')])
};
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return new Response('life-balance-telegram-v1');
    if (path !== '/telegram') return new Response('Not found', {status: 404});
    if (request.method !== 'POST') return new Response('Method not allowed', {status: 405});
    if (!env.BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) return new Response('Not configured', {status: 503});
    if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.TELEGRAM_WEBHOOK_SECRET) return new Response('Forbidden', {status: 403});
    if (Number(request.headers.get('content-length')) > 65536) return new Response('Too large', {status: 413});
    let update;
    try { update = await request.json(); } catch { return new Response('Invalid JSON', {status: 400}); }
    const msg = update?.message;
    if (msg?.chat?.type !== 'private' || !Number.isSafeInteger(msg.chat.id) || msg.chat.id <= 0 || typeof msg.text !== 'string') return new Response('ok');
    const command = msg.text.match(/^\/([a-z]+)(?:@lifebalance_shop_bot)?(?:\s|$)/i)?.[1]?.toLowerCase();
    if (!command || (command !== 'myid' && !Object.hasOwn(commands, command))) return new Response('ok');
    const payload = command === 'myid' ? {text: 'ID вашего личного чата: ' + msg.chat.id} : commands[command];
    try {
      const result = await fetch('https://api.telegram.org/bot' + env.BOT_TOKEN + '/sendMessage', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({chat_id:msg.chat.id, ...payload})});
      if (!result.ok || !(await result.json()).ok) return new Response('Telegram unavailable', {status:502});
      return new Response('ok');
    } catch { return new Response('Telegram unavailable', {status:502}); }
  }
};
