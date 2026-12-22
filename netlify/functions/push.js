// Уведомления на телефон. Действия:
//  GET  ?action=key            — публичный ключ VAPID (он не секретный, нужен приложению для подписки)
//  POST {action:'test', sub}   — пробное уведомление на присланную подписку (нужен ключ отправки APP_TOKEN)
// Переменные Netlify: VAPID_PUBLIC, VAPID_PRIVATE (создаёт само приложение), APP_TOKEN, ALLOWED_ORIGIN.
const { sendPush } = require('../lib/webpush');

const ORIGIN = process.env.ALLOWED_ORIGIN || 'https://armeevevgeny-oss.github.io';
const CORS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'content-type, x-app-token', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const reply = (code, obj) => ({ statusCode: code, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(obj) });

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod === 'GET') return reply(200, { key: process.env.VAPID_PUBLIC || null });
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Только GET или POST' });
  if (!process.env.APP_TOKEN) return reply(500, { error: 'Не задана переменная APP_TOKEN' });
  const token = event.headers['x-app-token'] || event.headers['X-App-Token'];
  if (token !== process.env.APP_TOKEN) return reply(401, { error: 'Неверный ключ отправки' });
  let d; try { d = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body || '{}'); } catch { return reply(400, { error: 'Неверный формат запроса' }); }
  if (d.action !== 'test') return reply(400, { error: 'Неизвестное действие' });
  try {
    const r = await sendPush(d.sub, { title: 'ИИ-ассистент', body: 'Уведомления работают', url: './' });
    if (!r.ok) return reply(502, { error: r.gone ? 'Подписка устарела — включите уведомления заново' : `Служба уведомлений ответила ${r.status} ${r.text}` });
    return reply(200, { ok: true });
  } catch (e) { return reply(400, { error: e.message }); }
};
