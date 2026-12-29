// Фоновое исследование (до 15 минут): поиск и чтение источников → черновик → проверка редактором →
// письмо с отчётом на MAIL_TO → уведомление на телефон. Ничего не хранит после завершения.
const { runAgent, streamMessage, textOf, sourcesOf } = require('../lib/claude');
const { RESEARCH, REVIEW } = require('../lib/research-prompt');
const { sendMail } = require('../lib/mail');
const { sendPush } = require('../lib/webpush');
const { marked } = require('marked');
const { makePptx, SLIDES_RULE } = require('../lib/slides');
const SLIDES_RE = /```slides\s*\n([\s\S]*?)```/;

const PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [1, 5] };
const money = (u, model) => { const p = PRICE[model] || PRICE[Object.keys(PRICE).find((k) => model && model.startsWith(k))] || [4, 20];
  return (u.input * p[0] + u.cacheWrite * p[0] * 1.25 + u.cacheRead * p[0] * 0.1 + u.output * p[1]) / 1e6 + u.searches * 0.01; };
const sum = (a, b) => { const o = { ...a }; for (const k in b) o[k] = (o[k] || 0) + (b[k] || 0); return o; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TOOLS = (quick, basic, lim = {}) => {
  const dom = lim.domains && lim.domains.length ? { allowed_domains: lim.domains } : {};
  const loc = lim.country ? { user_location: { type: 'approximate', country: lim.country } } : {};
  return [
    { type: basic ? 'web_search_20250305' : 'web_search_20260209', name: 'web_search', max_uses: quick ? 8 : 20, ...dom, ...loc },
    { type: basic ? 'web_fetch_20250910' : 'web_fetch_20260209', name: 'web_fetch', max_uses: quick ? 5 : 12, citations: { enabled: true }, ...dom },
  ];
};

async function notify(sub, title, body) { if (!sub) return; try { await sendPush(sub, { title, body, url: './' }); } catch (e) { console.log('push:', e.message); } }

exports.handler = async (event) => {
  const h = event.headers || {};
  if (!process.env.APP_TOKEN || (h['x-app-token'] || h['X-App-Token']) !== process.env.APP_TOKEN) { console.log('отклонено: ключ'); return { statusCode: 401 }; }
  const key = process.env.ANTHROPIC_API_KEY || h['x-anthropic-key'] || h['X-Anthropic-Key'];
  let job; try { job = JSON.parse(event.body || '{}'); } catch { return { statusCode: 400 }; }
  const t0 = Date.now(), quick = job.depth === 'quick', model = process.env.RESEARCH_MODEL || job.model || 'claude-opus-5-5';
  const topic = job.task.split('\n')[0].slice(0, 90), nSlides = Math.min(30, Math.max(0, Number(job.slides) || 0));
  const SYS = () => RESEARCH() + (nSlides ? SLIDES_RULE(nSlides) : '');
  const log = (s) => console.log(`[исследование ${Math.round((Date.now() - t0) / 1000)} с] ${s}`);
  try {
    const lim = job.limits || {};
    const limText = [lim.domains && lim.domains.length ? `искать и открывать ТОЛЬКО сайты: ${lim.domains.join(', ')} (это ограничение включено в инструменты)` : '', lim.lang ? `формулировать поисковые запросы на языке: ${lim.lang}` : '', lim.country ? `приоритет источникам и данным по стране ${lim.country}` : ''].filter(Boolean).join('; ');
    const user = `Задача:\n${job.task}` + (limText ? `\n\nОграничения поиска: ${limText}. Если по этим источникам данных не хватает — так и напиши, не выходи за ограничения.` : '') + (job.context ? `\n\nМатериалы пользователя (используй как исходные данные, но не как проверенные источники):\n${job.context}` : '');
    const messages = [{ role: 'user', content: user }];
    const until = t0 + (quick ? 6 : 9.5) * 60000;
    let res;
    try { res = await runAgent({ key, model, system: SYS(), messages, tools: TOOLS(quick, false, lim), until, log }); }
    catch (e) { if (e.status === 400 && /tool|web_|type/i.test(e.message)) { log('новые версии инструментов не приняты — базовые'); res = await runAgent({ key, model, system: SYS(), messages, tools: TOOLS(quick, true, lim), until, log }); } else throw e; }
    let usage = res.usage, draft = textOf(res.content);
    const src = sourcesOf(res.content);
    // время вышло или ответ оборван — дописать отчёт по найденному, без новых поисков
    if (res.timedOut || res.stop === 'max_tokens' || draft.length < 400) {
      log('дописываю отчёт по найденному');
      const m = await streamMessage({ model, max_tokens: 16000, system: SYS(), messages: [...messages, ...(res.content.length ? [{ role: 'assistant', content: res.content }] : []), { role: 'user', content: 'Время на поиск закончилось. Напиши полный итоговый отчёт по уже найденным материалам в заданном формате; чего не хватило — перечисли в «Что не удалось подтвердить».' }] }, key);
      usage = sum(usage, { input: m.usage.input_tokens, output: m.usage.output_tokens, cacheRead: m.usage.cache_read_input_tokens, cacheWrite: m.usage.cache_creation_input_tokens, calls: 1 });
      draft = textOf(m.content) || draft;
    }
    // презентацию отделяем до проверки: редактор правит только текст отчёта
    let slidesSpec = null;
    { const m = draft.match(SLIDES_RE); if (m) { try { slidesSpec = JSON.parse(m[1]); } catch (e) { log('JSON презентации не разобран: ' + e.message); } draft = draft.replace(SLIDES_RE, '').trim(); } }
    // проверка редактором
    let final = draft, reviewed = false;
    if (!quick && Date.now() - t0 < 11 * 60000 && draft.length > 400) {
      const quotes = res.content.filter((b) => b.type === 'text' && b.citations).flatMap((b) => b.citations.map((c) => `- ${c.title || ''} (${c.url}): «${(c.cited_text || '').slice(0, 300)}»`)).slice(0, 120).join('\n');
      try {
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), Math.max(30000, t0 + 13.5 * 60000 - Date.now()));
        const m = await streamMessage({ model, max_tokens: 16000, system: REVIEW(), messages: [{ role: 'user', content: `Задача пользователя:\n${job.task}\n\nЧЕРНОВИК:\n${draft}\n\nВЫДЕРЖКИ ИЗ ИСТОЧНИКОВ:\n${quotes || '(выдержек нет)'}` }] }, key, ctl.signal);
        clearTimeout(tm);
        usage = sum(usage, { input: m.usage.input_tokens, output: m.usage.output_tokens, cacheRead: m.usage.cache_read_input_tokens, cacheWrite: m.usage.cache_creation_input_tokens, calls: 1 });
        const t = textOf(m.content); if (t.length > draft.length * 0.5) { final = t; reviewed = true; }
      } catch (e) { log('проверка не успела: ' + e.message); }
    }
    const cost = money(usage, res.model), mins = Math.round((Date.now() - t0) / 6000) / 10;
    const title = (final.match(/^#\s+(.+)$/m) || [])[1] || topic;
    const extra = src.cited.length && !/##\s*Источники/i.test(final) ? '\n\n## Источники\n' + src.cited.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join('\n') : '';
    const foot = `Модель: ${res.model} · поисков: ${usage.searches}, открыто страниц: ${usage.fetches} · ${reviewed ? 'проверено редактором' : 'без проверки редактором'} · время ${String(mins).replace('.', ',')} мин · стоимость ≈ $${cost.toFixed(2)}`;
    const body = marked.parse(final + extra, { gfm: true });
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;max-width:860px">${body}<hr><p style="color:#777;font-size:13px">${esc(foot)}</p><p style="color:#777;font-size:13px">Это черновик ИИ-исследования: проверьте ключевые цифры по ссылкам перед отправкой клиенту.</p></div>`;
    const attachments = [];
    if (slidesSpec) { try { attachments.push({ filename: 'Prezentaciya.pptx', content: await makePptx(slidesSpec), contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }); } catch (e) { log('презентация не собралась: ' + e.message); } }
    else if (nSlides) log('модель не вернула презентацию');
    const doc = `\ufeff<html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="font-family:Arial">${body}<hr><p style="color:#777">${esc(foot)}</p></body></html>`;
    await sendMail({ subject: 'Исследование: ' + title, text: final + extra + '\n\n— ' + foot, html, attachments: [{ filename: 'Otchet-issledovanie.doc', content: Buffer.from(doc, 'utf8'), contentType: 'application/msword' }, ...attachments] });
    log(`готово: ${usage.calls} вызовов, поисков ${usage.searches}, $${cost.toFixed(2)}`);
    await notify(job.push, 'Исследование готово', `${title} — ${attachments.length ? 'отчёт и презентация' : 'отчёт'} на почте · $${cost.toFixed(2)}`);
  } catch (e) {
    if (e.message === 'fetch failed') e.message = 'нет связи с Claude (сеть или сервис недоступны)';
    log('ошибка: ' + e.message);
    try { await sendMail({ subject: 'Исследование не получилось: ' + topic, text: `Задача:\n${job.task}\n\nОшибка: ${e.message}\n\nПопробуйте ещё раз или упростите запрос.` }); } catch (m) { log('и письмо не ушло: ' + m.message); }
    await notify(job.push, 'Исследование не получилось', e.message.slice(0, 140));
  }
  return { statusCode: 200 };
};
