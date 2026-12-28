import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { run, tick, UserError } from './commands.js';
import { addDays, lastDate } from './domain.js';
import { DATA, nextStatement, seed } from './seed.js';
import { servicesCsv, view } from './view.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const FILES = new Map(['index.html', 'app.js', 'style.css', 'icon.svg'].map(f => [f, readFileSync(join(PUBLIC, f))]));
/** Календарь демо: данные кончаются в ноябре, дальше день в копии идёт вместе с настоящим. */
export function wind(s, real = new Date().toISOString().slice(0, 10)) {
  const day = s.clock && addDays(s.clock.day, Math.round((Date.parse(real) - Date.parse(s.clock.at)) / 864e5));
  if (!day || day < lastDate(s)) s.clock = { at: real, day: lastDate(s) };
  const now = day > s.clock.day ? day : s.clock.day, moved = now !== s.now;
  s.now = now;
  return tick(s) || moved;
}

/** Демо: прошёл месяц, банк прислал платежи и итог по каждой карте. */
function nextMonth(state) {
  const { csv, month, cards } = nextStatement(state);
  return run(state, 'import', { csv, full: true, bank: { month, cards } });
}

const MAX_BODY = 1.5e6, KEEP_DAYS = 90, MAX_SPACES = 20000;

export function createApp(dbPath) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, state TEXT NOT NULL, seen_at INTEGER NOT NULL)`);
  const q = {
    get: db.prepare('SELECT state FROM spaces WHERE id = ?'),
    put: db.prepare('INSERT INTO spaces VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, seen_at = excluded.seen_at'),
    count: db.prepare('SELECT count(*) AS n FROM spaces'),
    clean: db.prepare('DELETE FROM spaces WHERE seen_at < ?'),
  };
  // Копию из старой версии сервиса считаем отсутствующей: браузер заведёт новую, а не застрянет на ошибке.
  const load = id => { const r = q.get.get(id), s = r && JSON.parse(r.state); if (!s?.clock || s.data !== DATA) return null; if (wind(s)) save(id, s); return s; };
  const save = (id, state) => q.put.run(id, JSON.stringify(state), Date.now());

  // Не больше 200 новых копий в час с одного адреса. За обратным прокси адрес у всех общий: задайте TRUST_PROXY=1.
  const created = new Map();
  const address = req => (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  function allowNew(ip) {
    const hour = Math.floor(Date.now() / 36e5), k = `${ip}|${hour}`;
    if (created.size > 5000) created.clear();
    created.set(k, (created.get(k) ?? 0) + 1);
    return created.get(k) <= 200 && q.count.get().n < MAX_SPACES;
  }

  async function body(req) {
    const parts = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size <= MAX_BODY) parts.push(c); // лишнее дочитываем, но не храним: иначе браузер увидит обрыв вместо ответа
      else if (size > MAX_BODY * 20) break;
    }
    if (size > MAX_BODY) throw Object.assign(new Error('Файл больше 1,5 МБ'), { code: 413 });
    try { return JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw new UserError('Запрос не прочитан'); }
  }

  async function handle(req, res) {
    const path = req.url.split('?')[0];
    const json = (code, data) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
    if (path === '/healthz') return json(200, { ok: true });

    if (path === '/api/spaces' && req.method === 'POST') {
      if (!allowNew(address(req))) return json(429, { error: 'Слишком много новых копий демо. Попробуйте через час' });
      q.clean.run(Date.now() - KEEP_DAYS * 864e5);
      const id = randomBytes(12).toString('base64url');
      const fresh = seed(); wind(fresh); save(id, fresh);
      return json(201, { id });
    }
    const m = /^\/api\/spaces\/([\w-]{16})(?:\/([\w.]+))?$/.exec(path);
    if (m) {
      const [, id, action] = m;
      if (req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json')) return json(415, { error: 'Нужен JSON' });
        const args = await body(req);
        // Ниже нет await: чтение, изменение и запись идут подряд, параллельные запросы не теряют данные.
        const state = action === 'reset' ? (load(id) && seed()) : load(id);
        if (!state) return json(404, { error: 'Этой копии демо больше нет' });
        const result = action === 'reset' ? null : action === 'month' ? nextMonth(state) : run(state, action, args);
        wind(state); save(id, state);
        return json(200, { result, view: view(state) });
      }
      const state = load(id);
      if (!state) return json(404, { error: 'Этой копии демо больше нет' });
      const csv = action === 'services.csv' ? servicesCsv(state) : null;
      if (csv) {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${action.slice(0, -4)}-${csv.month}.csv"`, 'cache-control': 'no-store' });
        return res.end(csv.csv);
      }
      if (!action) return json(200, { view: view(state) });
    }
    if (path.startsWith('/api/')) return json(404, { error: 'Нет такого адреса' });

    const name = path === '/' || path.startsWith('/w/') ? 'index.html' : path.slice(1);
    const file = FILES.get(name);
    if (!file) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Страница не найдена'); }
    res.writeHead(200, { 'content-type': `${TYPES[extname(name)]}; charset=utf-8`, 'cache-control': 'no-cache' });
    res.end(file);
  }

  const server = createServer((req, res) => {
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-robots-tag', 'noindex');
    handle(req, res).catch(e => {
      const code = e instanceof UserError ? 400 : e.code === 413 ? 413 : 500;
      if (code === 500) console.error(e);
      if (res.headersSent) return res.end();
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: code === 500 ? 'Сбой на сервере. Данные не изменились, попробуйте ещё раз' : e.message }));
    });
  });
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8080);
  const server = createApp(process.env.DB_PATH ?? join(PUBLIC, '..', 'data', 'app.db')).listen(port, () => console.log(`http://localhost:${port}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
}
