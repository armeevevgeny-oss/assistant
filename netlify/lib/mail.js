// Отправка письма с ящика ассистента на единственный адрес MAIL_TO (общая для функций)
const nodemailer = require('nodemailer');
async function sendMail({ subject, text, html, attachments = [] }) {
  const need = ['MAIL_USER', 'MAIL_PASS', 'MAIL_TO'].filter((k) => !process.env[k]);
  if (need.length) throw new Error('Не заданы переменные: ' + need.join(', '));
  const t = nodemailer.createTransport({ host: process.env.MAIL_HOST || 'smtp.mail.ru', port: Number(process.env.MAIL_PORT || 465), secure: (process.env.MAIL_PORT || '465') === '465', auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS } });
  return t.sendMail({ from: `ИИ-ассистент <${process.env.MAIL_USER}>`, to: process.env.MAIL_TO, subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200), text, html, attachments });
}
module.exports = { sendMail };
