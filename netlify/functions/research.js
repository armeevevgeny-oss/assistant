// Приём задания на исследование: проверяет ключ, передаёт задание фоновой функции и сразу отвечает.
// Фоновая функция сама не умеет CORS, поэтому приложение обращается сюда.
const ORIGIN = process.env.ALLOWED_ORIGIN || 'https://armeevevgeny-oss.github.io';
const CORS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'content-type, x-app-token, x-anthropic-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (code, obj) => ({ statusCode: code, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(obj) });

// ограничения поиска: список сайтов (без https://), страна (ISO-2), язык запросов
function limits(d) {
  const domains = (Array.isArray(d.domains) ? d.domains : []).map((x) => String(x).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, ''))
    .filter((x) => /^[a-z0-9.-]+\.[a-z]{2,}(\/[\w\-./]*)?$/.test(x)).slice(0, 30);
  const country = /^[A-Za-z]{2}$/.test(d.country || '') ? d.country.toUpperCase() : '';
  const lang = String(d.lang || '').slice(0, 30);
  return { domains, country, lang };
}
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Только POST' });
  if (!process.env.APP_TOKEN) return reply(500, { error: 'Не задана переменная APP_TOKEN' });
  const h = event.headers || {};
  if ((h['x-app-token'] || h['X-App-Token']) !== process.env.APP_TOKEN) return reply(401, { error: 'Неверный ключ отправки' });
  const key = process.env.ANTHROPIC_API_KEY || h['x-anthropic-key'] || h['X-Anthropic-Key'];
  if (!key) return reply(400, { error: 'Нет ключа Anthropic: впишите его в настройках приложения или в переменную ANTHROPIC_API_KEY в Netlify' });
  let d; try { d = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body || '{}'); } catch { return reply(400, { error: 'Неверный формат запроса' }); }
  const task = String(d.task || '').trim();
  if (task.length < 10) return reply(400, { error: 'Опишите задачу исследования подробнее' });
  const job = { task: task.slice(0, 20000), context: String(d.context || '').slice(0, 150000), model: String(d.model || ''), push: d.push || null, depth: d.depth === 'quick' ? 'quick' : 'full', slides: Math.min(30, Math.max(0, Number(d.slides) || 0)), limits: limits(d), at: Date.now() };
  const base = process.env.DEPLOY_URL || process.env.URL;
  try {
    const r = await fetch(base + '/.netlify/functions/research-background', { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-token': process.env.APP_TOKEN, 'x-anthropic-key': key }, body: JSON.stringify(job) });
    if (r.status !== 202 && !r.ok) return reply(502, { error: 'Фоновая функция не приняла задание: ' + r.status });
  } catch (e) { return reply(502, { error: 'Не удалось запустить исследование: ' + e.message }); }
  return reply(200, { ok: true, eta: job.depth === 'quick' ? '3–6 минут' : '7–14 минут' });
};
