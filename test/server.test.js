import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.js';

const start = db => new Promise(r => { const s = createApp(db).listen(0, () => r({ s, url: `http://localhost:${s.address().port}` })); });
const stop = s => new Promise(r => { s.close(r); s.closeAllConnections(); });
const post = (u, b = {}) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

test('копии демо не видят друг друга, данные переживают перезапуск', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-')), db = join(dir, 'a.db');
  let { s, url } = await start(db);
  const [a, b] = await Promise.all([1, 2].map(async () => (await (await post(url + '/api/spaces')).json()).id));
  await Promise.all(['p5', 'p6', 'p7'].map(id => post(`${url}/api/spaces/${a}/leave`, { id })));
  await stop(s);
  ({ s, url } = await start(db));
  const left = async id => (await (await fetch(`${url}/api/spaces/${id}`)).json()).view.left.length;
  assert.equal(await left(a), 7); assert.equal(await left(b), 4);
  await post(`${url}/api/spaces/${a}/reset`);
  assert.equal(await left(a), 4);
  await stop(s); rmSync(dir, { recursive: true });
});
test('ошибки понятны и ничего не ломают', async t => {
  const { s, url } = await start(':memory:');
  t.after(() => stop(s));
  const { id } = await (await post(url + '/api/spaces')).json(), base = `${url}/api/spaces/${id}`;
  assert.equal((await post(base + '/constructor')).status, 400);
  assert.match(await (await fetch(base + '/services.csv')).text(), /Proxy-Seller/);
  assert.equal((await post(base + '/import', { csv: 'x' })).status, 400);
  assert.equal((await post(base + '/import', { csv: 'я'.repeat(1e6) })).status, 413);
  assert.equal((await fetch(`${url}/api/spaces/${'z'.repeat(16)}`)).status, 404);
  assert.equal((await fetch(url + '/..%2fsrc/server.js')).status, 404);
  assert.equal((await fetch(url + '//')).status, 404);
  assert.equal((await fetch(url + '/w/' + id)).status, 200);
});
test('копия из старой версии не ломает запуск', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-')), db = join(dir, 'a.db'), old = 'a'.repeat(16);
  const { s, url } = await start(db);
  const d = new DatabaseSync(db); d.prepare('INSERT INTO spaces VALUES (?, ?, ?)').run(old, '{"people":[],"subs":[]}', Date.now()); d.close();
  const r = await fetch(`${url}/api/spaces/${old}`);
  await stop(s); rmSync(dir, { recursive: true });
  assert.equal(r.status, 404);
});
