// Вызов Claude с серверными инструментами (поиск, чтение страниц) в потоковом режиме.
// Поток нужен, чтобы долгий ответ не обрывался по таймауту ожидания заголовков.
const BASE = () => process.env.ANTHROPIC_BASE || 'https://api.anthropic.com';

async function streamMessage(body, key, signal) {
  const r = await fetch(BASE() + '/v1/messages', {
    method: 'POST', signal,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, stream: true }),
  });
  if (!r.ok) { const t = await r.text().catch(() => ''); const e = new Error(`Claude ${r.status}: ${t.slice(0, 300)}`); e.status = r.status; throw e; }
  const msg = { content: [], stop_reason: null, usage: {} };
  const partial = {};
  const dec = new TextDecoder(); let buf = '';
  const handle = (ev) => {
    if (ev.type === 'message_start') { msg.usage = { ...(ev.message.usage || {}) }; msg.model = ev.message.model; }
    else if (ev.type === 'content_block_start') { msg.content[ev.index] = JSON.parse(JSON.stringify(ev.content_block)); if (msg.content[ev.index].type === 'text' && !msg.content[ev.index].citations) delete msg.content[ev.index].citations; }
    else if (ev.type === 'content_block_delta') {
      const b = msg.content[ev.index], d = ev.delta;
      if (d.type === 'text_delta') b.text = (b.text || '') + d.text;
      else if (d.type === 'input_json_delta') partial[ev.index] = (partial[ev.index] || '') + d.partial_json;
      else if (d.type === 'citations_delta') (b.citations = b.citations || []).push(d.citation);
      else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + d.thinking;
      else if (d.type === 'signature_delta') b.signature = d.signature;
    }
    else if (ev.type === 'content_block_stop') { if (partial[ev.index] != null) { try { msg.content[ev.index].input = JSON.parse(partial[ev.index] || '{}'); } catch { msg.content[ev.index].input = {}; } delete partial[ev.index]; } }
    else if (ev.type === 'message_delta') { if (ev.delta && ev.delta.stop_reason) msg.stop_reason = ev.delta.stop_reason; if (ev.usage) Object.assign(msg.usage, ev.usage); }
    else if (ev.type === 'error') { throw new Error('Claude: ' + ((ev.error && ev.error.message) || 'ошибка потока')); }
  };
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (data) handle(JSON.parse(data));
    }
  }
  msg.content = msg.content.filter(Boolean);
  return msg;
}

// Убирает незавершённый вызов инструмента в конце (если прервали по времени)
function completeBlocks(content) {
  const out = [...content]; const ids = new Set(out.filter((b) => /_tool_result$/.test(b.type)).map((b) => b.tool_use_id));
  while (out.length && out[out.length - 1].type === 'server_tool_use' && !ids.has(out[out.length - 1].id)) out.pop();
  return out.filter((b) => b.type !== 'server_tool_use' || ids.has(b.id));
}

// Цикл: продолжает ход при pause_turn, пока не закончит или не выйдет время
async function runAgent({ key, model, system, messages, tools, maxTokens = 16000, until, log = () => {} }) {
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0, fetches: 0, calls: 0 };
  const add = (u = {}) => { usage.input += u.input_tokens || 0; usage.output += u.output_tokens || 0; usage.cacheRead += u.cache_read_input_tokens || 0; usage.cacheWrite += u.cache_creation_input_tokens || 0;
    const s = u.server_tool_use || {}; usage.searches += s.web_search_requests || 0; usage.fetches += s.web_fetch_requests || 0; usage.calls++; };
  let turn = []; let stop = null; let timedOut = false; let usedModel = model;
  for (let round = 0; round < 12; round++) {
    const left = until - Date.now(); if (left < 20000) { timedOut = true; break; }
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), left - 5000);
    let m;
    try { m = await streamMessage({ model, max_tokens: maxTokens, system, tools, messages: turn.length ? [...messages, { role: 'assistant', content: turn }] : messages }, key, ctl.signal); }
    catch (e) { clearTimeout(t); if (e.name === 'AbortError') { timedOut = true; break; } throw e; }
    clearTimeout(t);
    add(m.usage); usedModel = m.model || usedModel; turn = [...turn, ...m.content]; stop = m.stop_reason;
    log(`раунд ${round + 1}: ${stop}, блоков ${m.content.length}`);
    if (stop !== 'pause_turn') break;
  }
  return { content: completeBlocks(turn), stop, timedOut, usage, model: usedModel };
}

const textOf = (content) => content.filter((b) => b.type === 'text').map((b) => b.text).join('');
function sourcesOf(content) {
  const seen = new Map();
  for (const b of content) {
    if (b.type === 'text' && b.citations) for (const c of b.citations) if (c.url && !seen.has(c.url)) seen.set(c.url, c.title || c.url);
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.url && !seen.has(r.url)) seen.set(r.url, { found: true, title: r.title || r.url });
  }
  const cited = [...seen].filter(([, v]) => typeof v === 'string').map(([url, title]) => ({ url, title }));
  const found = [...seen].filter(([, v]) => typeof v !== 'string').map(([url, v]) => ({ url, title: v.title }));
  return { cited, found };
}

module.exports = { streamMessage, runAgent, textOf, sourcesOf, completeBlocks };
