// Сборка презентации .pptx из JSON, который пишет модель. Типы слайдов:
// bullets | kpi | chart | table | twocol | section | sources. Диаграммы — настоящие, редактируются в PowerPoint.
const PptxGenJS = require('./vendor/pptxgen');
const INK = '1A1A1A', ACC = 'EC1B2F', SUB = '666666', LIGHT = 'F3F3F3', FONT = 'Arial';
const PALETTE = ['EC1B2F', '1A1A1A', '8C8C8C', 'F28C96', '4D4D4D', 'C9C9C9'];
const s = (v, n = 400) => String(v == null ? '' : v).slice(0, n);
const num = (v) => { const x = Number(String(v).replace(',', '.').replace(/[^\d.\-]/g, '')); return isFinite(x) ? x : 0; };

function header(p, sl, title, i, total) {
  sl.background = { color: 'FFFFFF' };
  sl.addShape(p.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: 7.5, fill: { color: ACC }, line: { color: ACC } });
  sl.addText(s(title, 140), { x: 0.6, y: 0.35, w: 12.1, h: 0.9, fontFace: FONT, fontSize: 26, bold: true, color: INK, fit: 'shrink', valign: 'top' });
  sl.addText(`${i} / ${total}`, { x: 11.9, y: 7.0, w: 1.1, h: 0.3, fontFace: FONT, fontSize: 10, color: SUB, align: 'right' });
}

function build(spec) {
  const p = new PptxGenJS(); p.layout = 'LAYOUT_WIDE'; p.title = s(spec.title, 200);
  const slides = Array.isArray(spec.slides) ? spec.slides.slice(0, 40) : [];
  const total = slides.length + 1;
  // титул
  const t = p.addSlide(); t.background = { color: INK };
  t.addShape(p.ShapeType.rect, { x: 0, y: 0, w: 0.35, h: 7.5, fill: { color: ACC }, line: { color: ACC } });
  t.addText(s(spec.title || 'Презентация', 160), { x: 0.9, y: 2.2, w: 11.5, h: 1.8, fontFace: FONT, fontSize: 40, bold: true, color: 'FFFFFF', fit: 'shrink', valign: 'bottom' });
  if (spec.subtitle) t.addText(s(spec.subtitle, 240), { x: 0.9, y: 4.1, w: 11.5, h: 1, fontFace: FONT, fontSize: 18, color: 'D0D0D0', valign: 'top' });
  slides.forEach((d, k) => {
    const sl = p.addSlide(), i = k + 2, type = d.type || 'bullets';
    if (type === 'section') {
      sl.background = { color: ACC };
      sl.addText(s(d.title, 140), { x: 0.9, y: 2.6, w: 11.5, h: 1.6, fontFace: FONT, fontSize: 36, bold: true, color: 'FFFFFF', fit: 'shrink' });
      if (d.subtitle) sl.addText(s(d.subtitle, 240), { x: 0.9, y: 4.2, w: 11.5, h: 1, fontFace: FONT, fontSize: 18, color: 'FFFFFF' });
    } else {
      header(p, sl, d.title, i, total);
      if (type === 'kpi') {
        const items = (d.items || []).slice(0, 4), w = 12.1 / Math.max(1, items.length);
        items.forEach((it, j) => {
          const x = 0.6 + j * w;
          sl.addShape(p.ShapeType.rect, { x: x + 0.05, y: 1.8, w: w - 0.25, h: 3.6, fill: { color: LIGHT }, line: { color: LIGHT } });
          sl.addShape(p.ShapeType.rect, { x: x + 0.05, y: 1.8, w: 0.08, h: 3.6, fill: { color: ACC }, line: { color: ACC } });
          sl.addText(s(it.value, 20), { x: x + 0.3, y: 2.0, w: w - 0.6, h: 1.4, fontFace: FONT, fontSize: 44, bold: true, color: INK, fit: 'shrink' });
          sl.addText(s(it.label, 160), { x: x + 0.3, y: 3.4, w: w - 0.6, h: 1.4, fontFace: FONT, fontSize: 16, color: '333333', valign: 'top', fit: 'shrink' });
          if (it.source) sl.addText(s(it.source, 80), { x: x + 0.3, y: 4.85, w: w - 0.6, h: 0.4, fontFace: FONT, fontSize: 11, color: SUB });
        });
        if (d.note) sl.addText(s(d.note, 300), { x: 0.6, y: 5.8, w: 12.1, h: 1, fontFace: FONT, fontSize: 14, color: '333333' });
      } else if (type === 'chart') {
        const kind = { bar: p.ChartType.bar, line: p.ChartType.line, pie: p.ChartType.pie, doughnut: p.ChartType.doughnut }[d.chart] || p.ChartType.bar;
        const labels = (d.labels || []).map((x) => s(x, 40)).slice(0, 24);
        const series = (d.series || []).slice(0, 6).map((se) => ({ name: s(se.name, 60), labels, values: labels.map((_, j) => num((se.values || [])[j])) }));
        if (labels.length && series.length) {
          const round = kind === p.ChartType.pie || kind === p.ChartType.doughnut;
          sl.addChart(kind, round ? series.slice(0, 1) : series, { x: 0.6, y: 1.5, w: d.text ? 8 : 12.1, h: 5.1, chartColors: PALETTE, showLegend: series.length > 1 || round, legendPos: 'b', legendFontFace: FONT,
            catAxisLabelFontFace: FONT, valAxisLabelFontFace: FONT, catAxisLabelFontSize: 12, valAxisLabelFontSize: 11, showValue: !round, dataLabelFontSize: 11, dataLabelFontFace: FONT,
            dataLabelFormatCode: d.unit === '%' ? '0.0"%"' : '#,##0.##', showPercent: round, barGapWidthPct: 60, valGridLine: { color: 'E5E5E5', size: 0.5 } });
        }
        if (d.text) sl.addText(s(d.text, 600), { x: 8.9, y: 1.6, w: 3.8, h: 4.8, fontFace: FONT, fontSize: 15, color: '333333', valign: 'top', fit: 'shrink' });
        if (d.note) sl.addText(s(d.note, 200), { x: 0.6, y: 6.7, w: 11, h: 0.4, fontFace: FONT, fontSize: 11, color: SUB });
      } else if (type === 'table') {
        const cols = (d.columns || []).slice(0, 7).map((c) => s(c, 60));
        const rows = (d.rows || []).slice(0, 12).map((r) => cols.map((_, j) => s((r || [])[j], 120)));
        if (cols.length) sl.addTable([cols.map((c) => ({ text: c, options: { bold: true, color: 'FFFFFF', fill: { color: INK } } })), ...rows.map((r, j) => r.map((c) => ({ text: c, options: { fill: { color: j % 2 ? 'FFFFFF' : LIGHT } } })))],
          { x: 0.6, y: 1.5, w: 12.1, fontFace: FONT, fontSize: rows.length > 8 ? 11 : 13, color: '222222', border: { type: 'solid', color: 'DDDDDD', pt: 0.5 }, autoPage: false, valign: 'middle' });
        if (d.note) sl.addText(s(d.note, 200), { x: 0.6, y: 6.7, w: 11, h: 0.4, fontFace: FONT, fontSize: 11, color: SUB });
      } else if (type === 'twocol') {
        [d.left || {}, d.right || {}].forEach((c, j) => {
          const x = 0.6 + j * 6.15;
          sl.addText(s(c.title, 80), { x, y: 1.5, w: 5.9, h: 0.6, fontFace: FONT, fontSize: 18, bold: true, color: j ? INK : ACC });
          sl.addText((c.bullets || []).slice(0, 8).map((b) => ({ text: s(b, 220), options: { bullet: true } })), { x, y: 2.2, w: 5.9, h: 4.5, fontFace: FONT, fontSize: 15, color: '333333', valign: 'top', paraSpaceAfter: 6, fit: 'shrink' });
        });
      } else if (type === 'sources') {
        sl.addText((d.items || []).slice(0, 18).map((x) => ({ text: s(x, 260), options: { breakLine: true } })), { x: 0.6, y: 1.5, w: 12.1, h: 5.4, fontFace: FONT, fontSize: 11, color: '333333', valign: 'top', fit: 'shrink' });
      } else {
        sl.addText((d.bullets || []).slice(0, 8).map((b) => ({ text: s(b, 260), options: { bullet: true } })), { x: 0.8, y: 1.6, w: 11.8, h: 5.2, fontFace: FONT, fontSize: 19, color: '333333', valign: 'top', paraSpaceAfter: 10, fit: 'shrink' });
      }
    }
    if (d.notes) sl.addNotes(s(d.notes, 3000));
  });
  return p;
}
async function makePptx(spec) { return build(spec).write({ outputType: 'nodebuffer' }); }

const SLIDES_RULE = (n) => `\n\nПРЕЗЕНТАЦИЯ. После отчёта добавь блок \`\`\`slides с JSON презентации примерно на ${n || 10} слайдов по материалам отчёта (цифры — только из отчёта, с номерами источников). Схема: {"title":"…","subtitle":"…","slides":[ … ]}, где каждый слайд — один из типов:
{"type":"section","title":"…","subtitle":"…"} — разделитель;
{"type":"kpi","title":"…","items":[{"value":"12 %","label":"что это","source":"[2]"}],"note":"…"} — 2–4 крупные цифры;
{"type":"chart","title":"вывод одной фразой","chart":"bar|line|pie|doughnut","labels":["2022","2023"],"series":[{"name":"…","values":[1,2]}],"unit":"%|","text":"короткий комментарий","note":"Источник: [1]"};
{"type":"table","title":"…","columns":["…"],"rows":[["…"]],"note":"…"};
{"type":"twocol","title":"…","left":{"title":"…","bullets":["…"]},"right":{"title":"…","bullets":["…"]}};
{"type":"bullets","title":"вывод, а не тема","bullets":["…"]} — не больше 5 пунктов;
{"type":"sources","title":"Источники","items":["[1] …"]} — последним слайдом.
В каждом слайде можно "notes" — текст для докладчика. Заголовки — выводами. Не больше двух подряд слайдов типа bullets.`;

module.exports = { makePptx, SLIDES_RULE };
