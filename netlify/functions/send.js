// Отправка письма с отдельного ящика Mail.ru на ОДИН заранее заданный адрес.
// Все секреты — в переменных окружения Netlify, в коде их нет.
// MAIL_USER — ящик ассистента на mail.ru, MAIL_PASS — пароль для внешних приложений,
// MAIL_TO — единственный получатель, APP_TOKEN — ключ отправки (его же вводят в настройках приложения),
// ALLOWED_ORIGIN — адрес приложения (https://armeevevgeny-oss.github.io).
const nodemailer = require('nodemailer');
const { sendPush } = require('../lib/webpush');

const ORIGIN = process.env.ALLOWED_ORIGIN || 'https://armeevevgeny-oss.github.io';
const CORS = {
  'Access-Control-Allow-Origin': ORIGIN,
  'Access-Control-Allow-Headers': 'content-type, x-app-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (code, obj) => ({ statusCode: code, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(obj) });

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Только POST' });
  const need = ['MAIL_USER', 'MAIL_PASS', 'MAIL_TO', 'APP_TOKEN'].filter((k) => !process.env[k]);
  if (need.length) return reply(500, { error: 'Не заданы переменные: ' + need.join(', ') });
  const token = event.headers['x-app-token'] || event.headers['X-App-Token'];
  if (token !== process.env.APP_TOKEN) return reply(401, { error: 'Неверный ключ отправки' });

  let d;
  try { d = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body || '{}'); }
  catch { return reply(400, { error: 'Неверный формат запроса' }); }

  const subject = String(d.subject || 'ИИ-ассистент').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const text = String(d.text || '').slice(0, 100000);
  const html = d.html ? String(d.html).slice(0, 400000) : undefined;
  const attachments = (Array.isArray(d.attachments) ? d.attachments : []).slice(0, 10).map((a) => ({
    filename: String(a.filename || 'file').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120),
    content: String(a.content || ''),
    encoding: 'base64',
    contentType: a.contentType ? String(a.contentType) : undefined,
  }));

  const transport = nodemailer.createTransport({
    host: process.env.MAIL_HOST || 'smtp.mail.ru',
    port: Number(process.env.MAIL_PORT || 465),
    secure: (process.env.MAIL_PORT || '465') === '465',
    auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS },
  });
  try {
    const info = await transport.sendMail({
      from: `ИИ-ассистент <${process.env.MAIL_USER}>`,
      to: process.env.MAIL_TO, // единственный получатель — адрес из запроса не принимается
      subject, text, html, attachments,
    });
    // уведомление на телефон, если приложение прислало подписку (её сервер не хранит)
    let push = null;
    if (d.push) {
      try { const r = await sendPush(d.push, { title: 'Письмо отправлено', body: subject, url: './' }); push = r.ok ? 'ok' : (r.gone ? 'gone' : 'error ' + r.status); }
      catch (e) { push = 'error: ' + e.message; }
    }
    return reply(200, { ok: true, id: info.messageId, push });
  } catch (e) {
    return reply(502, { error: 'Почта не приняла письмо: ' + e.message });
  }
};
