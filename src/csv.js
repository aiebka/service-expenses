// Разбор выписки. Незнакомые строки не теряем молча, а возвращаем в errors.
const HEADERS = {
  date: ['дата', 'date'],
  amount: ['сумма', 'amount'],
  raw: ['описание', 'назначение', 'description', 'merchant'],
  card: ['карта', 'card'],
  currency: ['валюта', 'currency'],
};

function splitRows(text, sep) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim()));
}

export function parseAmount(s) {
  // Рубли и евро не вырезаем: такая строка уйдёт в ошибки, а не превратится в доллары.
  let v = String(s).replace(/[\s\u00a0\u202f$]/g, '').replace('−', '-');
  if (v.includes(',') && v.includes('.')) {
    v = v.lastIndexOf(',') > v.lastIndexOf('.') ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  } else v = v.replace(',', '.');
  return /^[+-]?\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
}

export function parseDate(s) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const ru = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s);
  const out = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : ru ? `${ru[3]}-${ru[2]}-${ru[1]}` : null;
  if (!out) return null;
  const d = new Date(out + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().startsWith(out) ? out : null;
}

export function parseStatement(input) {
  const text = String(input).replace(/^\uFEFF/, '');
  const head = text.split('\n', 1)[0];
  const sep = [';', '\t', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = splitRows(text, sep);
  const names = (rows.shift() ?? []).map(h => h.toLowerCase());
  const col = {};
  for (const [k, words] of Object.entries(HEADERS)) col[k] = names.findIndex(n => words.some(w => n.startsWith(w)));
  if (col.date < 0 || col.amount < 0 || col.raw < 0) {
    throw new Error('В первой строке файла нужны столбцы: дата, сумма, описание и, по возможности, карта');
  }
  if (/руб|rub|₽|eur|евро|€/i.test(names[col.amount])) throw new Error('Нужны суммы в долларах, а в файле другая валюта');
  const tx = [], errors = [];
  rows.forEach((r, i) => {
    if (r.every(c => !c)) return;
    const date = parseDate(r[col.date] ?? ''), amount = parseAmount(r[col.amount] ?? ''), raw = r[col.raw] ?? '';
    const foreign = r[col.currency] && !/^(usd|\$|доллар)/i.test(r[col.currency]); // рубли и евро не выдаём за доллары
    if (!date || amount === null || !raw || foreign) { errors.push({ line: i + 2, text: r.join(sep).slice(0, 120) }); return; }
    tx.push({ date, amount, raw: raw.slice(0, 200), card: (r[col.card] ?? '').replace(/\D/g, '').slice(-4) });
  });
  // Банки показывают расход то с минусом, то без. Расходов в выписке по картам всегда больше, чем возвратов.
  const minus = tx.filter(t => t.amount < 0).length;
  if (minus && minus * 2 >= tx.length) for (const t of tx) t.amount = -t.amount;
  return { tx, errors };
}
