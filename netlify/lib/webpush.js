// v1.0 · Web Push без внешних библиотек: шифрование RFC 8291 (aes128gcm) и подпись VAPID RFC 8292.
// Подписку телефона сервер НЕ хранит: приложение присылает её вместе с запросом,
// сервер отвечает уведомлением на неё же. Так в облаке не остаётся списка устройств.
const crypto = require('crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

// Разрешены только настоящие службы уведомлений (Apple, Google, Mozilla, Microsoft)
const ALLOWED = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
function checkSub(sub) {
  if (!sub || typeof sub !== 'object' || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error('нет подписки на уведомления');
  const u = new URL(sub.endpoint);
  if (u.protocol !== 'https:' || !ALLOWED.some((r) => r.test(u.hostname))) throw new Error('неизвестная служба уведомлений: ' + u.hostname);
  const p = fromB64u(sub.keys.p256dh), a = fromB64u(sub.keys.auth);
  if (p.length !== 65 || p[0] !== 4 || a.length !== 16) throw new Error('повреждённая подписка');
  return { endpoint: u, p256dh: p, auth: a };
}

function encrypt(p256dh, auth, plaintext, salt = crypto.randomBytes(16), asPrivate = null) {
  const ecdh = crypto.createECDH('prime256v1');
  if (asPrivate) ecdh.setPrivateKey(asPrivate); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(p256dh);
  const prkKey = hmac(auth, secret);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), p256dh, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, body]);
}

function vapidKey() {
  const pub = fromB64u(process.env.VAPID_PUBLIC || ''), d = process.env.VAPID_PRIVATE || '';
  if (pub.length !== 65 || !d) throw new Error('в Netlify не заданы ключи уведомлений VAPID_PUBLIC и VAPID_PRIVATE');
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)), d }, format: 'jwk' });
  return { pub, key };
}
function vapidHeader(endpoint) {
  const { pub, key } = vapidKey();
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: endpoint.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || 'https://armeevevgeny-oss.github.io/assistant/' }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + claims), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${b64u(pub)}`;
}

// payload: {title, body, url}. Возвращает {ok, status, gone}
async function sendPush(sub, payload) {
  const s = checkSub(sub);
  const body = encrypt(s.p256dh, s.auth, JSON.stringify(payload).slice(0, 3000));
  const r = await fetch(s.endpoint.href, { method: 'POST', headers: { Authorization: vapidHeader(s.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body });
  const text = r.ok ? '' : (await r.text().catch(() => '')).slice(0, 200);
  return { ok: r.ok, status: r.status, gone: r.status === 404 || r.status === 410, text };
}

module.exports = { sendPush, checkSub, encrypt, vapidHeader, b64u, fromB64u };
