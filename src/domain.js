// Все правила сервиса. Чистые функции над состоянием: ни сети, ни базы, ни текущего времени.
import { hint } from './hints.js';

export const LIMITS = {
  autoPrice: 150_00, teamAuto: 300_00, trialDays: 30, trialWarnDays: 7,
  silentMax: 500_00, leadDays: 3, keepDays: 90, renewDays: 14, futureDays: 92, graceDays: 10, lagDays: 3, staleDays: 45,
};
/** На общем хостинге, прокси и трекерах держится работа. Личная лицензия команду не держит. */
export const isCritical = (category, kind) => ['hosting', 'proxy', 'tracker'].includes(category) && kind !== 'personal';
/** Кто отвечает на вопросы по общим сервисам, если хозяина нет. */
export const COMMON_TEAM = 'Финансы и операции';

// ---------- даты и деньги ----------
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export function addMonths(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
}
const MONTHS = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
export const ruDate = d => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const usd = c => (c < 0 ? '−' : '') + '$' + (Math.abs(c) / 100)
  .toLocaleString('ru-RU', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
export const plural = (n, one, few, many) => {
  const a = n % 100, b = n % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
};

// ---------- кто списал ----------
const NOISE = new Set(['INC', 'LTD', 'LLC', 'GMBH', 'CORP', 'MONTHLY', 'SUBSCRIPTION', 'SUBSCR', 'BILL', 'INVOICE', 'COM', 'WWW']);
const MIDDLEMEN = /^(PAYPAL|PADDLE\.NET|PADDLE|FS|SP|STRIPE|2CO\.COM|GUMROAD)\s*\*\s*/;
export function merchantKey(raw) {
  const up = raw.toUpperCase().trim();
  const words = up.replace(MIDDLEMEN, '').replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ')
    .filter(w => w && !NOISE.has(w) && !/\d.*\d.*\d.*\d/.test(w));
  // Остался только посредник или номер заказа: общего правила не строим, берём строку целиком.
  return words.join(' ') || up;
}
const ruleId = (key, card) => `${key}|${card}`;
function indexRules(state) {
  const map = new Map(state.rules.map(r => [ruleId(r.key, r.card ?? ''), r]));
  return t => {
    const exact = map.get(ruleId(t.key, t.card)), wide = map.get(ruleId(t.key, ''));
    // Правило из заявки действует со дня покупки и не забирает чужие прошлые списания.
    return exact ?? (wide && t.date >= (wide.from ?? '') ? wide : undefined);
  };
}

// ---------- платежи с карт ----------
export const lastDate = state => state.tx.reduce((m, t) => (t.date > m ? t.date : m), '');
/** Сегодняшний день. Календарь ведёт сервер (state.now), но выписка не может прийти из будущего. */
export const today = state => (state.now > lastDate(state) ? state.now : lastDate(state));
export const isCard = card => /^\d+$/.test(card);
/** До какого дня есть платежи по карте. У команд карты разные, и данные по одной не говорят ничего об остальных. */
const coveredTo = (state, card) => (state.cover ? state.cover[card] ?? '' : lastDate(state));
/** День, до которого выписка есть по всем картам компании. */
export const fullTo = state => (state.cover ? state.cards.map(c => coveredTo(state, c.last4)).sort()[0] ?? '' : lastDate(state));
/** Последний месяц, закрытый выписками по всем картам. Начатый или неполный месяц занизил бы расходы. */
export const closedMonth = state => monthDone(fullTo(state));
export function monthDone(d) {
  return Number(d.slice(8)) >= 25 ? d.slice(0, 7) : addMonths(d.slice(0, 7) + '-01', -1).slice(0, 7);
}

/** Повторная загрузка ничего не удваивает, а две настоящие одинаковые покупки за день сохраняются обе. */
export function importTx(state, rows) {
  const fp = t => [t.date, t.amount, t.raw, t.card].join('|');
  const have = new Map();
  for (const t of state.tx) have.set(fp(t), (have.get(fp(t)) ?? 0) + 1);
  let added = 0;
  for (const r of rows) {
    const k = fp(r), n = have.get(k) ?? 0;
    if (n > 0) { have.set(k, n - 1); continue; }
    state.tx.push({ ...r, key: merchantKey(r.raw) });
    added++;
  }
  return { added, skipped: rows.length - added };
}

// ---------- вывод по каждой подписке ----------
export function classify(state) {
  const now = today(state), seen = fullTo(state), month = closedMonth(state), rule = indexRules(state);
  const people = new Map(state.people.map(p => [p.id, p]));
  const bySub = new Map(), unknown = new Map();
  let ignored = 0;
  for (const t of state.tx) {
    const r = rule(t);
    if (r?.ignore) { if (t.date.startsWith(month)) ignored += t.amount; continue; }
    const [map, id] = r ? [bySub, r.subId] : [unknown, ruleId(t.key, t.card)];
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(t);
  }

  const items = state.subs.map(s => {
    const tx = (bySub.get(s.id) ?? []).toSorted((a, b) => a.date.localeCompare(b.date));
    const charges = tx.filter(t => t.amount > 0), last = charges.at(-1);
    const yearly = s.period === 'year';
    const inMonth = sum(tx.filter(t => t.date.startsWith(month)), t => t.amount);
    const recent = last && last.date > addDays(seen, -LIMITS.staleDays) ? last.amount : 0;
    // rate: сколько подписка стоит в месяц. Для годовой это 1/12 платежа.
    const rate = yearly ? Math.round((last?.amount ?? s.price ?? 0) / 12)
      : Math.max(inMonth, 0) || recent || (charges.length ? 0 : s.price ?? 0);
    return {
      ...s, tx, last, yearly, rate, inMonth: yearly ? 0 : inMonth,
      owner: people.get(s.ownerId) ?? null,
      next: last ? addMonths(last.date, yearly ? 12 : 1) : null,
      team: s.shared ? null : people.get(s.ownerId)?.team ?? null,
      asksTeam: people.get(s.ownerId)?.team ?? COMMON_TEAM,
      reasons: [], save: 0, question: false,
    };
  });

  const live = items.filter(i => i.status === 'active');
  for (const i of items) {
    if (i.status === 'cancelled') { judgeCancelled(i, state); continue; }
    if (i.status === 'to_cancel') {
      i.verdict = 'todo'; i.save = i.rate;
      i.reasons = [i.blockedAt ? `Сисадмин не может зайти в аккаунт с ${ruDate(i.blockedAt)}` : `Решили отключить ${ruDate(i.decidedAt)}`];
      i.question = !!i.blockedAt;
      continue;
    }
    const cut = [], check = [];
    if (!i.owner) check.push('Нет ответственного');
    else if (i.owner.status === 'left') {
      const since = i.tx.filter(t => t.amount > 0 && t.date > i.owner.leftAt);
      const paid = since.length ? `. С тех пор списано ${usd(sum(since, t => t.amount))}` : '';
      const text = `${i.owner.name} не работает с ${ruDate(i.owner.leftAt)}${paid}`;
      (i.kind === 'personal' ? cut : check).push(text);
    }
    if (i.trialEnd && i.trialEnd < now) cut.push(`Пробный срок вышел ${ruDate(i.trialEnd)}`);
    else if (i.trialEnd && i.trialEnd <= addDays(now, LIMITS.trialWarnDays)) check.push(`Пробный срок до ${ruDate(i.trialEnd)}`);
    if (i.keptUntil && i.keptUntil < now) check.push(`Срок подтверждения вышел ${ruDate(i.keptUntil)}`);
    if (yearlySoon(i, now)) check.push(`${ruDate(i.next)} спишут сразу за год: ${usd(i.last.amount)}`);
    const twin = i.keptUntil >= now ? null : findTwin(i, live);
    if (twin) (i.kind === 'personal' ? cut : check).push(i.kind === 'personal' ? `Есть общий ${i.name} ${twin.shared ? 'на всю компанию' : `у команды «${twin.team}»`}` : `Второй платёж за тот же сервис, основной ${usd(twin.rate)}`);
    if (i.price && i.last && i.last.amount > i.price * 1.1) check.push(`Просили ${usd(i.price)}, списали ${usd(i.last.amount)}`);
    // Главное правило: у каждой подписки есть дата, до которой её подтвердили. Нет даты, значит решения ещё не было.
    if (!cut.length && !check.length && !i.keptUntil && !i.trialEnd) check.push('Ещё никто не подтвердил, что нужен');

    i.due = i.askedAt ? addDays(i.askedAt, LIMITS.leadDays) : null;
    i.late = !!i.due && now > i.due;
    // На критичных и общих держится работа всех: их молчание на отключение не отправляет.
    if (i.late && !i.critical && !i.shared) cut.push(...check.splice(0));
    i.verdict = cut.length && !i.critical ? 'cut' : cut.length + check.length ? 'check' : 'ok';
    i.reasons = [...cut, ...check];
    i.save = i.verdict === 'cut' ? i.rate : 0;
    i.question = i.verdict !== 'ok';
  }

  const groups = [...unknown].map(([id, tx]) => {
    const charges = tx.filter(t => t.amount > 0);
    const meta = state.groupMeta?.[id] ?? {}, whose = guessTeam(state, meta, tx[0]);
    return {
      id, ...whose, late: !!whose.team && !!meta.at && now > addDays(meta.at, LIMITS.leadDays), due: whose.team && meta.at ? addDays(meta.at, LIMITS.leadDays) : null,
      askedAt: meta.at ?? null, key: tx[0].key, card: tx[0].card, raw: tx[0].raw, count: tx.length,
      total: sum(tx, t => t.amount), first: tx.map(t => t.date).sort()[0], last: tx.map(t => t.date).sort().at(-1),
      inMonth: sum(tx.filter(t => t.date.startsWith(month)), t => t.amount),
      yearly: charges.length === 1 && charges[0].date < addDays(seen, -LIMITS.staleDays), tx,
    };
  }).sort((a, b) => b.inMonth - a.inMonth || b.total - a.total);
  return { now, month, items, groups, ignored };
}

/** Чей расход: сказал человек, карта одной команды, похожая покупка одной из двух. Иначе честно «та или эта». */
function guessTeam(state, meta, t) {
  const candidates = state.cards.find(c => c.last4 === t.card)?.teams ?? [];
  if (meta.team) return { team: meta.team, basis: 'manual', why: meta.by ?? 'указал бухгалтер', candidates };
  if (candidates.length === 1) return { team: candidates[0], basis: 'card', why: 'по карте', candidates };
  const name = hint(t.key)?.name, asked = name ? state.requests.filter(r => r.status !== 'declined' && candidates.includes(r.team) && sameService(r.name, name)) : [];
  if (new Set(asked.map(r => r.team)).size === 1) return { team: asked[0].team, basis: 'guess', why: `предположительно: просит ${asked[0].name}`, candidates };
  return { team: null, basis: null, why: '', candidates };
}

/** Факт: сколько списал банк по каждой карте. Отражение: наши строки по той же карте. Нет итога банка, значит сверять не с чем. */
export function reconcile(state, month) {
  const bank = state.bank?.[month];
  if (!bank) return null;
  const ours = {};
  for (const t of state.tx) if (t.date.startsWith(month) && isCard(t.card)) ours[t.card] = (ours[t.card] ?? 0) + t.amount;
  const bad = [...new Set([...Object.keys(bank), ...Object.keys(ours)])].map(card => ({ card, bank: bank[card] ?? 0, ours: ours[card] ?? 0 })).filter(c => c.bank !== c.ours);
  return { bank: sum(Object.values(bank), x => x), ours: sum(Object.values(ours), x => x), bad };
}

const yearlySoon = (i, now) => i.yearly && i.next && i.next >= now && i.next <= addDays(now, LIMITS.renewDays) && !(i.keptUntil >= i.next);

/** Отмену доказывает только выписка по той же карте. Списание в первые дни после отмены ещё не тревога. */
function judgeCancelled(i, state) {
  const seen = i.last ? coveredTo(state, i.last.card) : '';
  const late = i.tx.filter(t => t.amount > 0 && t.date > addDays(i.cancelledAt, LIMITS.lagDays));
  i.save = i.savedRate ?? i.rate;
  if (!i.last) {
    i.verdict = 'saved'; i.save = 0; i.reasons = ['Покупку отменили до первого платежа'];
  } else if (late.length) {
    i.verdict = 'alarm'; i.save = 0;
    i.reasons = [`Отменили ${ruDate(i.cancelledAt)}, но ${ruDate(late.at(-1).date)} снова списали ${usd(late.at(-1).amount)}`];
  } else if (!isCard(i.last.card) && state.cover) {
    i.verdict = 'unproven'; i.save = 0; i.reasons = [`Отменён ${ruDate(i.cancelledAt)}. Платили не картой компании, сами проверить не можем`];
  } else if (seen >= addDays(i.next, LIMITS.graceDays) || (seen >= i.next && Number(seen.slice(8)) >= 25)) {
    i.verdict = 'saved'; i.reasons = ['Проверили по карте: больше не списывают'];
  } else {
    i.verdict = 'wait'; i.reasons = [`Отменён ${ruDate(i.cancelledAt)}. После ${ruDate(i.next)} проверим, не списали ли снова`];
  }
}

/** Лишним считаем личную подписку рядом с командной, а из двух командных ту, что дешевле. */
function findTwin(i, live) {
  const same = live.filter(o => o !== i && o.kind === 'team' && o.name.toLowerCase() === i.name.toLowerCase());
  if (i.kind === 'personal') return same[0];
  return same.find(o => o.rate > i.rate || (o.rate === i.rate && o.id < i.id));
}

// ---------- расходы по месяцам ----------
/** Строка на месяц: обычные и годовые платежи, разбивка по получателям (id подписки или id неразобранной группы). */
export function monthly(state) {
  const rule = indexRules(state), subs = new Map(state.subs.map(s => [s.id, s])), out = new Map();
  for (const t of state.tx) {
    const r = rule(t);
    if (r?.ignore) continue;
    const m = t.date.slice(0, 7), sub = r && subs.get(r.subId);
    if (!out.has(m)) out.set(m, { month: m, regular: 0, yearly: 0, by: new Map() });
    const row = out.get(m);
    if (sub?.period === 'year') { row.yearly += t.amount; continue; }
    row.regular += t.amount;
    const id = sub ? sub.id : ruleId(t.key, t.card);
    row.by.set(id, (row.by.get(id) ?? 0) + t.amount);
  }
  const end = closedMonth(state);
  return [...out.values()].filter(r => r.month <= end).sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
}

// ---------- новая покупка ----------
/** «Figma Pro» и Figma, «Chat GPT» и ChatGPT: то же самое. Zoominfo и Zoom: нет, сравниваем целыми словами. */
export function sameService(a, b) {
  const words = x => x.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const inside = (big, small) => big.some((_, i) => big.some((_, j) => j >= i && big.slice(i, j + 1).join('') === small.join('')));
  const x = words(a), y = words(b);
  return x.length > 0 && y.length > 0 && (inside(x, y) || inside(y, x));
}
export function judgeRequest(state, req) {
  const now = today(state), person = state.people.find(p => p.id === req.ownerId);
  const rate = req.period === 'year' ? Math.round(req.price / 12) : req.price;
  const why = [];
  if (req.period === 'year') why.push('Оплата сразу за год');
  if (rate > LIMITS.autoPrice) why.push(`Дороже ${usd(LIMITS.autoPrice)} в месяц`);
  const same = state.subs.find(s => s.status === 'active' && sameService(s.name, req.name));
  if (same) {
    const holder = state.people.find(p => p.id === same.ownerId && p.status === 'active');
    why.push(`Уже платим за ${same.name}${holder ? `, спросите место: ${holder.name}` : ''}`);
  }
  const key = merchantKey(req.name), lost = classify(state).groups.find(g => g.key === key || ` ${req.name.toLowerCase()} `.includes(` ${hint(g.key)?.name.toLowerCase()} `));
  if (!same && lost) why.push(`Уже платим за ${hint(lost.key)?.name ?? lost.raw}, ${usd(lost.inMonth)}`);
  const spent = sum(state.requests.filter(r => r.status === 'auto' && r.team === person?.team
    && r.createdAt.slice(0, 7) === now.slice(0, 7)), r => r.rate);
  if (spent + rate > LIMITS.teamAuto) why.push(`Команда уже взяла без согласования ${usd(spent)} из ${usd(LIMITS.teamAuto)} за месяц`);
  return { auto: why.length === 0, why, rate, team: person?.team };
}
export function nextWorkday(d) {
  let x = addDays(d, 1);
  while ([0, 6].includes(new Date(x + 'T00:00:00Z').getUTCDay())) x = addDays(x, 1);
  return x;
}
