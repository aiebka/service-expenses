import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseStatement } from '../src/csv.js';
import { addMonths, classify, closedMonth, importTx, judgeRequest, merchantKey, monthly, nextWorkday } from '../src/domain.js';
import { run, tick } from '../src/commands.js';
import { nextStatement, seed } from '../src/seed.js';
import { wind } from '../src/demo.js';
import { local, localCsv } from '../src/browser.js';
import { view } from '../src/view.js';

const worker = { id: 'a', name: 'Анна', team: 'T', status: 'active', leftAt: null };
const gone = { id: 'b', name: 'Борис', team: 'T', status: 'left', leftAt: '2026-05-12' };
function mini(sub, txs, more = {}) {
  const s = { seq: 9, people: [{ ...worker }, { ...gone }], cards: [], teams: [{ name: 'T', leadId: 'a' }], requests: [], log: [], tx: [], subs: [{ id: 's1', name: 'X', category: 'ai', critical: false, kind: 'team', period: 'month', ownerId: 'a', status: 'active', keptUntil: '2099-01-01', ...sub }], rules: [{ key: 'XSVC', card: '1', subId: 's1' }], ...more };
  importTx(s, txs.map(([date, amount, raw = 'XSVC', card = '1']) => ({ date, amount, raw, card })));
  return s;
}
const months = (n, amount) => Array.from({ length: n }, (_, i) => [addMonths('2026-03-28', i), amount]);
const item = (s, id = 's1') => classify(s).items.find(i => i.id === id);

test('описание в выписке сводится к имени продавца', () => {
  assert.equal(merchantKey('PADDLE.NET* OCTOBROWSER'), 'OCTOBROWSER');
  assert.equal(merchantKey('HETZNER ONLINE GMBH 8812345'), 'HETZNER ONLINE');
  assert.equal(merchantKey('XK7 DIGITAL'), 'XK7 DIGITAL');
  assert.equal(merchantKey('PAYPAL *88123456'), 'PAYPAL *88123456');
});
test('суммы и CSV разных форматов', () => {
  assert.equal(parseAmount('1 234,56'), 123456);
  assert.equal(parseAmount('1,234.56'), 123456);
  assert.equal(parseAmount('абв'), null);
  const r = parseStatement('\uFEFFДата;Сумма;Описание;Карта\r\n01.11.2026;-10,50;"A;B";*1234\r\n31.02.2026;-1;C;1\r\n02.11.2026;5;REFUND;1234\r\n03.11.2026;-7;D;1234\r\n');
  assert.deepEqual(r.tx.map(t => [t.date, t.amount, t.raw]), [['2026-11-01', 1050, 'A;B'], ['2026-11-02', -500, 'REFUND'], ['2026-11-03', 700, 'D']]);
  assert.equal(r.errors[0].line, 3);
  assert.throws(() => parseStatement('a,b\n1,2'), /столбцы/);
});
test('повторная и пересекающаяся загрузка не удваивает, одинаковые покупки за день сохраняются', () => {
  const s = mini({}, []);
  const rows = [1, 1, 2].map(d => ({ date: `2026-05-0${d}`, amount: 5, raw: 'P', card: '1' }));
  assert.deepEqual(importTx(s, rows), { added: 3, skipped: 0 });
  assert.deepEqual(importTx(s, rows), { added: 0, skipped: 3 });
  assert.equal(importTx(s, [...rows, { date: '2026-05-09', amount: 5, raw: 'P', card: '1' }]).added, 1);
});
test('личная подписка ушедшего: отключить; командная и критичная: только проверить', () => {
  const personal = item(mini({ kind: 'personal', ownerId: 'b' }, months(4, 2000)));
  assert.equal(personal.verdict, 'cut'); assert.equal(personal.save, 2000);
  assert.equal(personal.question, true, 'руководителя всё равно спрашиваем');
  assert.match(personal.reasons[0], /Борис не работает с 12 мая/);
  assert.equal(item(mini({ ownerId: 'b' }, months(4, 2000))).verdict, 'check');
  const prod = item(mini({ kind: 'personal', critical: true, ownerId: 'b' }, months(4, 2000)));
  assert.equal(prod.verdict, 'check'); assert.equal(prod.save, 0);
});
test('несколько причин дают одну сумму', () => {
  const i = item(mini({ kind: 'personal', ownerId: 'b', trialEnd: '2026-05-01' }, months(4, 2000)));
  assert.equal(i.reasons.length, 2); assert.equal(i.save, 2000);
});
test('возврат уменьшает расход, но не цену подписки и не её статус', () => {
  const i = item(mini({}, [['2026-05-28', 1000], ['2026-05-29', -1000]]));
  assert.equal(i.inMonth, 0); assert.equal(i.rate, 1000); assert.equal(i.verdict, 'ok');
});
test('годовая подписка: 1/12 в месяц, о продлении спрашиваем заранее', () => {
  const s = mini({ period: 'year', keptUntil: '2026-06-20' }, [['2025-06-10', 120000], ['2026-05-20', 1, 'Z']]);
  assert.equal(item(s).rate, 10000); assert.equal(item(s).verdict, 'ok', 'до продления три недели');
  s.now = '2026-05-30'; assert.equal(item(s).verdict, 'ok', 'подтверждён на дату продления');
  s.subs[0].keptUntil = '2026-06-05'; assert.match(item(s).reasons[0], /10 июня спишут сразу за год/);
});
test('у каждой подписки есть срок: нет подтверждения, вопрос; нет ответа, решает директор', () => {
  const s = mini({ keptUntil: null }, months(3, 2000));
  assert.match(item(s).reasons[0], /никто не подтвердил/);
  tick(s); assert.equal(item(s).due, '2026-05-31'); assert.equal(item(s).verdict, 'check');
  assert.throws(() => run(s, 'cancel', { id: 's1' }), /сначала отвечает руководитель/);
  s.now = '2026-06-01'; assert.equal(item(s).verdict, 'cut');
  run(s, 'cancel', { id: 's1' }); assert.equal(item(s).verdict, 'todo');
});
test('критичный сервис молчание не отключает, а перед отменой нужна копия данных', () => {
  const s = mini({ critical: true, ownerId: 'b' }, months(3, 2000)); tick(s); s.now = '2026-07-01';
  assert.equal(item(s).verdict, 'check'); assert.throws(() => run(s, 'cancel', { id: 's1' }), /руководитель/);
  assert.throws(() => run(s, 'answer', { id: 's1', value: 'yes' }), /кто теперь отвечает/);
  run(s, 'answer', { id: 's1', value: 'no' });
  assert.throws(() => run(s, 'done', { id: 's1' }), /копию данных/);
  run(s, 'done', { id: 's1', confirmed: true });
});
test('«не нужен» сразу у сисадмина, передумать можно до отмены', () => {
  const s = mini({}, months(3, 2000));
  run(s, 'answer', { id: 's1', value: 'no' }); assert.equal(item(s).verdict, 'todo');
  run(s, 'answer', { id: 's1', value: 'yes' }); assert.equal(item(s).verdict, 'ok');
  run(s, 'answer', { id: 's1', value: 'no' }); run(s, 'done', { id: 's1' });
  assert.throws(() => run(s, 'answer', { id: 's1', value: 'yes' }), /уже отключают/);
});
test('отмена: ждём выписку, потом подтверждаем или поднимаем тревогу', () => {
  const s = mini({}, months(3, 2000)); // последнее 28 мая
  run(s, 'answer', { id: 's1', value: 'no' }); run(s, 'done', { id: 's1' });
  assert.equal(item(s).verdict, 'wait');
  s.now = '2026-09-01'; assert.equal(item(s).verdict, 'wait', 'без новой выписки отмена не доказана'); delete s.now;
  const ok = structuredClone(s), near = structuredClone(s);
  importTx(ok, [{ date: '2026-07-20', amount: 1, raw: 'Z', card: '1' }]);
  assert.equal(item(ok).verdict, 'saved'); assert.equal(item(ok).save, 2000);
  importTx(near, [{ date: '2026-05-30', amount: 2000, raw: 'XSVC', card: '1' }]);
  assert.equal(item(near).verdict, 'wait', 'списание вдогонку не тревога');
  importTx(s, [{ date: '2026-06-28', amount: 2000, raw: 'XSVC', card: '1' }]);
  assert.equal(item(s).verdict, 'alarm'); assert.equal(item(s).save, 0);
  run(s, 'done', { id: 's1' }); assert.equal(item(s).verdict, 'wait');
});
test('отменили в середине месяца, а списание было раньше: тревоги нет', () => {
  const s = mini({}, months(3, 2000)); s.now = '2026-06-10';
  run(s, 'answer', { id: 's1', value: 'no' }); run(s, 'done', { id: 's1' });
  importTx(s, [{ date: '2026-06-01', amount: 2000, raw: 'XSVC', card: '1' }, { date: '2026-06-30', amount: 1, raw: 'Z', card: '1' }]);
  assert.equal(item(s).verdict, 'wait');
});
test('сисадмин не может зайти: вопрос уходит команде и возвращается', () => {
  const s = mini({}, months(3, 2000));
  run(s, 'answer', { id: 's1', value: 'no' }); run(s, 'blocked', { id: 's1' });
  assert.equal(item(s).question, true);
  run(s, 'access', { id: 's1' });
  assert.equal(item(s).question, false); assert.equal(item(s).verdict, 'todo');
});
test('бухгалтер промолчал: после срока можно покупать, до срока нельзя', () => {
  const s = mini({}, months(3, 2000)); s.now = '2026-06-10';
  run(s, 'request', { name: 'Дорогой', purpose: 'p', period: 'month', price: 40000, ownerId: 'a' });
  s.now = '2026-06-11'; tick(s); assert.equal(s.requests[0].status, 'pending');
  s.now = '2026-06-12'; tick(s); assert.equal(s.requests[0].status, 'silent');
  assert.ok(s.subs.some(x => x.name === 'Дорогой' && x.status === 'active'));
});
test('календарь идёт сам, новая выписка сдвигает его вперёд', () => {
  const s = seed(); wind(s, '2030-01-01'); assert.equal(s.now, '2026-12-28');
  wind(s, '2030-01-03'); assert.equal(s.now, '2026-12-30'); assert.equal(s.requests[0].status, 'silent');
  run(s, 'import', { csv: nextStatement(s).csv }); wind(s, '2030-01-03'); assert.equal(s.now, '2027-01-31');
  wind(s, '2030-01-04'); assert.equal(s.now, '2027-02-01');
});
test('крипта: платёж вносят руками, расход остаётся в общей сумме', () => {
  const s = seed(), was = view(s);
  run(s, 'pay', { name: 'Cryptomus VPN', amount: 5000, date: '2026-12-20', how: 'крипта', team: 'Influence' });
  const v = view(s), g = v.groups.find(x => x.raw === 'Cryptomus VPN');
  assert.equal(g.team, 'Influence'); assert.equal(g.basis, 'manual');
  assert.equal(v.spent - was.spent, 5000); assert.equal(v.manual - was.manual, 5000); assert.equal(v.check.ours, was.check.ours);
  assert.throws(() => run(s, 'pay', { name: 'X', amount: 1, date: '2027-05-01', how: 'крипта', team: 'Influence' }), /дату/);
});
test('привязка применяется к прошлым и будущим списаниям', () => {
  const s = mini({}, [['2026-04-05', 100, 'XK7 DIGITAL', '9'], ['2026-05-05', 100, 'XK7 DIGITAL', '9'], ['2026-05-28', 1]]);
  const [g] = classify(s).groups;
  run(s, 'assign', { groupId: g.id, name: 'Прокси', use: 'team', ownerId: 'a' });
  importTx(s, [{ date: '2026-06-05', amount: 100, raw: 'XK7 DIGITAL', card: '9' }]);
  assert.equal(classify(s).groups.length, 0);
  assert.equal(classify(s).items.find(i => i.name === 'Прокси').tx.length, 3);
});
test('покупка: границы лимитов, дубль, год', () => {
  const s = mini({ name: 'Figma' }, months(3, 2000));
  const ask = r => judgeRequest(s, { name: 'Новый', period: 'month', price: 15000, ownerId: 'a', ...r });
  assert.equal(ask({}).auto, true);
  assert.equal(ask({ price: 15001 }).auto, false);
  assert.equal(ask({ period: 'year' }).auto, false);
  for (const name of ['figma', 'Figma Pro', 'Fig Ma']) assert.match(ask({ name }).why[0], /спросите место: Анна/);
  assert.equal(ask({ name: 'Figmaster' }).auto, true);
  for (const n of ['A', 'B']) run(s, 'request', { name: n, purpose: 'p', period: 'month', price: 15000, ownerId: 'a' });
  assert.equal(ask({ price: 1 }).auto, false, 'лимит команды на месяц выбран');
  assert.equal(nextWorkday('2026-11-27'), '2026-11-30');
});
test('начатый месяц не считается закрытым', () => {
  assert.equal(closedMonth({ tx: [{ date: '2026-06-14' }] }), '2026-05');
  assert.equal(closedMonth({ tx: [{ date: '2026-06-30' }] }), '2026-06');
});

test('демо: 80 человек, около 60 платежей, суммы сходятся до цента', () => {
  const s = seed(), v = view(s);
  assert.equal(v.teams.reduce((a, t) => a + t.people.length, 0), 80);
  assert.equal(new Set(s.people.map(p => p.name)).size, s.people.length);
  assert.ok(v.services >= 52 && v.services <= 62, `сервисов ${v.services}`);
  const share = v.groups.length / (v.items.length + v.groups.length);
  assert.ok(share > .45 && share < .55, 'половина списаний никому не принадлежит');
  const last = monthly(s).at(-1);
  assert.equal(v.spent, last.regular); assert.equal(v.month, '2026-12'); assert.equal(v.delta, last.regular - monthly(s).at(-2).regular, 'сравниваем с прошлым месяцем');
  const all = k => v.teams.reduce((a, t) => a + t[k], 0) + v.common[k] + v.split.reduce((a, c) => a + c[k], 0);
  assert.equal(all('total'), v.spent, 'команды + общие + карты на две команды = весь расход');
  v.months.forEach((m, k) => assert.equal(v.teams.reduce((a, t) => a + t.months[k], 0) + v.common.months[k] + v.split.reduce((a, c) => a + c.months[k], 0), m.regular, `по месяцам тоже: ${m.month}`));
  assert.deepEqual(v.check.bad, []); assert.equal(v.spent + v.yearlySpent + v.ignored - v.manual, v.check.bank, 'учёт сходится с итогом банка');
  assert.deepEqual(v.items.filter(i => i.late).map(i => i.name).sort(), ['BigSpy', 'ElevenLabs'], 'директор решает только там, где промолчали');
  assert.ok(v.items.filter(i => i.verdict === 'ok').every(i => i.keptUntil || i.trialEnd), 'у каждого нужного сервиса есть срок');
  assert.equal(v.cut, v.items.filter(i => i.verdict === 'cut').reduce((a, i) => a + i.rate, 0));
});
test('демо: январские платежи ловят HeyGen и подтверждают то, что отключили', () => {
  const s = seed();
  const sem = s.subs.find(x => x.name === 'BigSpy');
  run(s, 'answer', { id: sem.id, value: 'no' }); run(s, 'done', { id: sem.id });
  run(s, 'request', { name: 'Suno Studio', purpose: 'p', period: 'month', price: 3000, ownerId: 'p1' });
  const { csv } = nextStatement(s);
  assert.equal(run(s, 'import', { csv }).errorCount, 0);
  assert.equal(run(s, 'import', { csv }).added, 0);
  const v = view(s), by = n => v.items.find(i => i.name === n);
  assert.equal(by('HeyGen').verdict, 'alarm');
  assert.equal(by('BigSpy').verdict, 'saved');
  assert.equal(by('Suno Studio').last, '2027-01-09');
  assert.ok(v.groups.some(g => g.key === 'SUNO AI'));
});

// ---------- найдено на приёмке ----------
const demo = () => { const s = seed(); return { s, sub: n => s.subs.find(x => x.name === n), next: () => run(s, 'import', { csv: nextStatement(s).csv }), look: n => view(s).items.find(i => i.name === n) }; };
const buy = (s, name, price = 4900, more = {}) => run(s, 'request', { name, purpose: 'p', period: 'month', price, ownerId: 'p1', ...more });

test('отменённая до платежа покупка экономией не считается, повторная не даёт ложной тревоги', () => {
  const { s, sub, next, look } = demo(), was = view(s).saved;
  buy(s, 'Opus Clip');
  run(s, 'answer', { id: sub('Opus Clip').id, value: 'no' }); run(s, 'done', { id: sub('Opus Clip').id });
  assert.equal(view(s).saved, was);
  buy(s, 'Opus Clip'); next();
  assert.equal(s.subs.filter(x => x.name === 'Opus Clip').length, 1);
  assert.equal(look('Opus Clip').verdict, 'cut'); // пробный срок вышел
  assert.equal(look('Opus Clip').last, '2027-01-09');
});
test('отмена подтверждается выпиской за полный месяц даже при списании в конце месяца', () => {
  const { s, sub, next, look } = demo();
  run(s, 'cancel', { id: sub('ElevenLabs').id }); run(s, 'done', { id: sub('ElevenLabs').id }); next();
  assert.equal(look('ElevenLabs').verdict, 'saved');
});
test('неразобранный сервис нельзя тихо купить второй раз', () => {
  const { s } = demo();
  assert.equal(buy(s, 'Loom', 1500).status, 'pending');
  run(s, 'decide', { id: s.requests[0].id, ok: true });
  assert.ok(view(s).groups.some(g => g.key === 'LOOM'), 'прошлые списания остаются у бухгалтера');
});
test('ежемесячный платёж нельзя записать годовым', () => {
  const { s, sub } = demo(), g = view(s).groups.find(x => x.key === 'LOOM');
  assert.throws(() => run(s, 'assign', { groupId: g.id, subId: sub('Zoom').id }), /помесячная/);
  assert.throws(() => run(s, 'assign', { groupId: g.id, name: 'Loom', use: 'team', yearly: true, ownerId: 'p1' }), /помесячная/);
});
test('после ухода людей ничего не зависает', () => {
  const { s, sub, next, look } = demo(), srv = sub('Vultr, тестовый сервер'), leadId = s.teams.find(t => t.name === 'Разработка').leadId;
  assert.throws(() => run(s, 'leave', { id: leadId }), /Выберите сотрудника/);
  assert.throws(() => run(s, 'leave', { id: leadId, newLeadId: 'p1' }), /из этой же команды/);
  run(s, 'leave', { id: leadId, newLeadId: srv.ownerId });
  assert.equal(view(s).teams.find(t => t.name === 'Разработка').lead.id, srv.ownerId);
  run(s, 'done', { id: srv.id, confirmed: true });
  next();
  run(s, 'done', { id: sub('HeyGen').id, confirmed: true }); next();
  assert.equal(look('HeyGen').verdict, 'saved');
  assert.ok(!view(s).items.some(i => i.reasons.join('. ').includes('..')));
  buy(s, 'Дорогой', 40000);
  const owner = s.requests[0].ownerId;
  run(s, 'leave', { id: owner, newLeadId: s.people.find(p => p.team === 'Баинг PWA' && p.id !== owner).id });
  assert.throws(() => run(s, 'decide', { id: s.requests[0].id, ok: true }), /больше не работает/);
});
test('чей расход: по карте, предположение с причиной, иначе обе команды карты; исправляют одним действием', () => {
  const { s, next } = demo(), g = k => view(s).groups.find(x => x.key === k);
  assert.deepEqual([g('XK7 DIGITAL').team, g('XK7 DIGITAL').basis], ['Фарм и интеграция', 'card']);
  assert.deepEqual([g('OCTOBROWSER').team, g('OCTOBROWSER').basis], ['Баинг Google', 'guess']); assert.match(g('OCTOBROWSER').why, /Octo Browser Advanced/);
  assert.equal(g('ADSPY').team, null); assert.deepEqual(g('ADSPY').candidates, ['Баинг PWA', 'Баинг Google']); assert.equal(g('ADSPY').due, null);
  const total = () => view(s).teams.find(t => t.name === 'Баинг Google').total, was = total();
  run(s, 'setTeam', { groupId: g('ADSPY').id, team: 'Баинг Google' });
  assert.equal(total() - was, g('ADSPY').inMonth); assert.equal(g('ADSPY').basis, 'manual');
  next(); assert.equal(g('ADSPY').team, 'Баинг Google', 'помним и для следующих платежей');
  run(s, 'assign', { groupId: g('ADSPY').id, name: 'AdSpy', use: 'company', ownerId: 'p20' });
  assert.equal(view(s).items.find(i => i.name === 'AdSpy').verdict, 'check', 'чьё, уже знаем, но нужен ли, ещё спросим');
});
test('потеряли платёж: сверка с банком показывает карту и сумму', () => {
  const { s } = demo(); s.tx = s.tx.filter(t => !(t.key === 'ANSTREX' && t.date.startsWith('2026-12')));
  const { bad } = view(s).check;
  assert.equal(bad.length, 1); assert.equal(bad[0].card, '9782'); assert.equal(bad[0].bank - bad[0].ours, 7999);
});
test('списали больше, чем просили: вопрос команде', () => {
  const { s, sub } = demo(); buy(s, 'Opus Clip');
  importTx(s, [{ date: '2027-01-02', amount: 9900, raw: 'OPUS CLIP', card: '6993' }]);
  assert.match(classify(s).items.find(i => i.id === sub('Opus Clip').id).reasons.join(), /Просили \$49, списали \$99/);
});
test('чужая валюта и опечатка в годе уходят в ошибки, возврат рядом со списанием не путает знак', () => {
  assert.equal(parseAmount('-9 900,00 ₽'), null);
  assert.equal(parseStatement('Дата;Сумма;Описание;Валюта\n01.11.2026;58000;A;RUB\n01.11.2026;5;B;USD').errors.length, 1);
  assert.deepEqual(parseStatement('date,amount,description\n2026-12-01,-100,A\n2026-12-02,30,A').tx.map(t => t.amount), [10000, -3000]);
  const { s } = demo();
  assert.throws(() => run(s, 'import', { csv: 'date,amount,description\n2062-11-01,5,A' }), /ни одной строки/);
});
test('демо-банк правдоподобен и во второй месяц', () => {
  const { s, next, look } = demo();
  buy(s, 'Годовой', 120000, { period: 'year' }); run(s, 'decide', { id: s.requests[0].id, ok: true });
  next(); next();
  assert.equal(look('Годовой').tx.length, 1);
  assert.equal(look('GitHub').inMonth, 25300);
  assert.equal(view(s).month, '2027-02');
});
test('оставленный сервис возвращается на пересмотр', () => {
  const { s, sub, next, look } = demo();
  run(s, 'answer', { id: sub('BigSpy').id, value: 'yes' });
  assert.equal(look('BigSpy').verdict, 'ok');
  for (let i = 0; i < 4; i++) next();
  assert.match(look('BigSpy').reasons[0], /Срок подтверждения вышел/);
});
test('выписка по одной карте не закрывает месяц и чужую отмену не подтверждает', () => {
  const { s, sub, look } = demo(), was = view(s);
  run(s, 'cancel', { id: sub('BigSpy').id }); run(s, 'done', { id: sub('BigSpy').id }); // карта 6993
  run(s, 'import', { csv: 'Дата;Сумма;Описание;Карта\n03.01.2027;-75;CANVA;2231\n28.01.2027;-79,96;CAPCUT;2231' });
  let v = view(s);
  assert.equal(v.month, '2026-12'); assert.equal(v.spent, was.spent);
  assert.equal(look('BigSpy').verdict, 'wait');
  run(s, 'import', { csv: nextStatement(s).csv }); v = view(s);
  assert.equal(v.month, '2027-01'); assert.equal(look('BigSpy').verdict, 'saved');
});
test('карта без платежей не держит месяц открытым', () => {
  const { s } = demo(), rows = nextStatement(s).csv.split('\n').filter(l => !l.endsWith(';7752')).join('\n');
  run(s, 'import', { csv: rows }); assert.equal(view(s).month, '2026-12');
  run(s, 'import', { csv: rows, full: true }); assert.equal(view(s).month, '2027-01');
});
test('платёж криптой не закрывает месяц, а отмену крипто-сервиса выписка не доказывает', () => {
  const { s, sub, next, look } = demo(); s.now = '2027-01-26';
  run(s, 'done', { id: sub('Vultr, тестовый сервер').id, confirmed: true });
  run(s, 'pay', { name: 'SMSPVA', amount: 9000, date: '2027-01-26', how: 'крипта', team: 'Influence' });
  assert.equal(view(s).month, '2026-12'); assert.equal(look('Vultr, тестовый сервер').verdict, 'wait');
  run(s, 'assign', { groupId: view(s).groups.find(g => g.key === 'SMSPVA').id, name: 'SMSPVA', use: 'team', ownerId: 'p1', drop: true });
  const saved = view(s).saved; run(s, 'done', { id: sub('SMSPVA').id }); next();
  assert.equal(look('SMSPVA').verdict, 'unproven'); assert.equal(look('SMSPVA').save, 0); assert.ok(view(s).saved >= saved);
});
test('крупную покупку молчание бухгалтера не пропускает: решает директор', () => {
  const { s } = demo(); buy(s, 'Большой', 2000000, { period: 'year' }); s.now = '2027-01-05'; tick(s);
  assert.equal(s.requests[0].status, 'pending'); assert.equal(s.requests[0].toDirector, true);
  run(s, 'decide', { id: s.requests[0].id, ok: false, by: 'director' }); assert.equal(s.log[0].who, 'Директор');
});
test('общие сервисы молчание на отключение не отправляет', () => {
  const { s, next, look } = demo(); for (let i = 0; i < 4; i++) next();
  assert.equal(look('Slack').verdict, 'check'); assert.equal(look('Slack').late, true);
});
test('суммы в рублях по заголовку не принимаем', () => {
  assert.throws(() => parseStatement('Дата;Сумма в RUB;Описание\n01.11.2026;5;A'), /долларах/);
});
test('покупку без ответа бухгалтера узнаём со следующего дня после срока, даже если календарь перескочил', () => {
  const { s, look } = demo(); buy(s, 'Дорогой', 40000);
  importTx(s, [{ date: '2027-01-09', amount: 40000, raw: 'ДОРОГОЙ', card: '9782' }, { date: '2027-01-31', amount: 1, raw: 'Z', card: '9782' }]); tick(s);
  assert.equal(look('Дорогой').last, '2027-01-09');
});

test('без сервера: решение сохраняется в браузере, ошибка ничего не портит, старая копия заменяется', () => {
  const box = new Map();
  globalThis.localStorage = { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  try {
    const first = local().view, item = first.items.find(i => i.name === 'BigSpy');
    local('cancel', { id: item.id, by: 'director' });
    const saved = box.get('service-expenses');
    assert.notDeepEqual(local().view.items.find(i => i.id === item.id), item);
    assert.throws(() => local('cancel', { id: 'нет такого' }));
    assert.equal(box.get('service-expenses'), saved);
    assert.equal(local('month').view.month, '2027-01');
    assert.match(localCsv().csv, /Hetzner/);
    assert.deepEqual(local('reset').view, first);
    box.set('service-expenses', '{"data":1}');
    assert.deepEqual(local().view, first);
  } finally { delete globalThis.localStorage; }
});
