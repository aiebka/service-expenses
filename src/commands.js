// Действия людей. Каждое меняет состояние и оставляет запись в журнале.
import { parseStatement } from './csv.js';
import { LIMITS, addDays, classify, fullTo, importTx, isCard, judgeRequest, merchantKey, nextWorkday, plural, ruDate, today, usd } from './domain.js';
import { hint } from './hints.js';

export class UserError extends Error {}
const need = (v, msg) => { if (!v) throw new UserError(msg); return v; };
const str = (v, max, msg) => need(typeof v === 'string' ? v.trim().slice(0, max) : '', msg);
const newId = (state, p) => `${p}${state.seq = (state.seq ?? 0) + 1}`;

const findSub = (s, id) => need(s.subs.find(x => x.id === id), 'Такого сервиса уже нет. Обновите страницу');
const findTeam = (s, name) => need(s.teams.find(t => t.name === name), 'Выберите команду');
const findGroup = (s, id) => need(classify(s).groups.find(g => g.id === id), 'Эти списания уже разобраны');
const activePerson = (s, id) => need(s.people.find(p => p.id === id && p.status === 'active'), 'Выберите сотрудника, который сейчас работает');
const itemOf = (s, id) => classify(s).items.find(i => i.id === findSub(s, id).id);
const leadOf = (s, team) => s.people.find(p => p.id === findTeam(s, team).leadId).name;
const log = (s, who, text, id) => s.log.unshift({ at: today(s), who, text, ...(id && { id }) });
const meta = (s, id) => ((s.groupMeta ??= {})[id] ??= {});

function toCancel(s, sub, who, text) {
  Object.assign(sub, { status: 'to_cancel', decidedAt: today(s), blockedAt: null, askedAt: null });
  log(s, who, text, sub.id);
}

export const COMMANDS = {
  // ---------- руководитель команды ----------
  /** «Нужен»: подтверждаем на 90 дней. «Не нужен»: сразу задача сисадмину, директор в цепочке не нужен. */
  answer(s, a) {
    const sub = findSub(s, a.id), i = itemOf(s, a.id), by = leadOf(s, i.asksTeam), now = today(s);
    need(['yes', 'no'].includes(a.value), 'Выберите ответ');
    need(sub.status === 'active' || (sub.status === 'to_cancel' && a.value === 'yes'), 'Этот сервис уже отключают');
    if (a.value === 'no') return toCancel(s, sub, by, `Не нужен, ${usd(i.rate)} в месяц`);
    if (a.ownerId) sub.ownerId = activePerson(s, a.ownerId).id;
    need(s.people.some(p => p.id === sub.ownerId && p.status === 'active'), 'Выберите, кто теперь отвечает за сервис');
    // price больше не нужен: цену подтвердили вместе с сервисом
    Object.assign(sub, { status: 'active', decidedAt: null, blockedAt: null, askedAt: null, trialEnd: null, price: null, keptUntil: addDays(now, LIMITS.keepDays) });
    log(s, by, `Нужен. Отвечает ${s.people.find(p => p.id === sub.ownerId).name}, спросим снова ${ruDate(sub.keptUntil)}`, sub.id);
  },
  /** Директор вмешивается только там, где руководитель промолчал. */
  cancel(s, a) {
    const sub = findSub(s, a.id), i = itemOf(s, a.id);
    need(i.verdict === 'cut' && i.late, `${sub.name}: сначала отвечает руководитель команды`);
    toCancel(s, sub, 'Директор', `Отключить, ${usd(i.rate)} в месяц: руководитель не ответил в срок`);
  },
  owner(s, a) {
    const sub = findSub(s, a.id), who = activePerson(s, a.ownerId);
    sub.ownerId = who.id;
    log(s, 'Руководитель', `Теперь отвечает ${who.name}`, sub.id);
  },
  access(s, a) {
    const sub = findSub(s, a.id);
    need(sub.status === 'to_cancel' && sub.blockedAt, 'Сисадмин уже зашёл');
    const by = leadOf(s, itemOf(s, a.id).asksTeam);
    sub.blockedAt = null;
    log(s, by, 'Доступ для отмены выдан', sub.id);
  },
  request(s, a) {
    const who = activePerson(s, a.ownerId);
    const req = {
      name: str(a.name, 60, 'Напишите название сервиса'), purpose: str(a.purpose, 200, 'Напишите, для чего нужен сервис'),
      period: need(['month', 'year'].includes(a.period) && a.period, 'Укажите, оплата за месяц или за год'), ownerId: who.id, critical: a.critical === true,
      price: need(Number.isInteger(a.price) && a.price > 0 && a.price <= 1e8 && a.price, 'Цена должна быть числом больше нуля'),
    };
    const v = judgeRequest(s, req);
    Object.assign(req, { id: newId(s, 'r'), createdAt: today(s), rate: v.rate, team: v.team, why: v.why, status: v.auto ? 'auto' : 'pending', due: v.auto ? null : nextWorkday(today(s)) });
    s.requests.unshift(req);
    log(s, leadOf(s, v.team), `${req.name}, ${usd(v.rate)} в месяц: ${v.auto ? 'купили сразу' : `ждёт бухгалтера до ${ruDate(req.due)}`}`, v.auto ? open(s, req) : null);
    return { status: req.status, why: v.why, due: req.due, trialEnd: v.auto ? addDays(today(s), LIMITS.trialDays) : null };
  },

  // ---------- бухгалтер ----------
  /** Одно действие вместо переписки: платёж этого продавца с этой карты теперь за командой, и прошлые, и будущие. */
  setTeam(s, a) {
    const g = findGroup(s, a.groupId), team = findTeam(s, a.team).name, boss = a.by === 'lead';
    Object.assign(meta(s, g.id), { team, at: today(s), by: boss ? 'указал руководитель' : 'указал бухгалтер' });
    log(s, boss ? 'Руководитель' : 'Бухгалтер', `${g.raw}: расход команды «${team}»`);
  },
  assign(s, a) {
    const g = findGroup(s, a.groupId);
    if (a.ignore === true) {
      s.rules.push({ key: g.key, card: g.card, ignore: true });
      log(s, 'Бухгалтер', `${g.raw}: не подписка`);
      return;
    }
    const charges = g.tx.filter(t => t.amount > 0).map(t => t.date).sort();
    const often = charges.length > 1 && charges.at(-1) < addDays(charges[0], 300);
    const noYear = 'Списаний несколько за год, значит это помесячная оплата. Снимите отметку «за год» или заведите отдельный сервис';
    let sub;
    if (a.subId) {
      sub = findSub(s, a.subId);
      need(sub.status === 'active', 'Этот сервис уже отключают. Выберите другой или заведите новый');
      need(!(often && sub.period === 'year'), noYear);
    } else {
      need(!(often && a.yearly === true), noYear);
      need(['team', 'personal', 'company'].includes(a.use), 'Укажите, кто пользуется');
      sub = {
        id: newId(s, 's'), name: str(a.name, 60, 'Напишите название сервиса'), critical: a.critical === true && a.use !== 'personal',
        kind: a.use === 'personal' ? 'personal' : 'team', shared: a.use === 'company', period: a.yearly === true ? 'year' : 'month',
        ownerId: activePerson(s, a.ownerId).id, status: 'active',
        // Руководитель, ответив «наше и нужно», уже подтвердил. Бухгалтер знает только чьё это, и руководителя ещё спросим.
        keptUntil: a.needed === true ? addDays(today(s), LIMITS.keepDays) : null,
      };
      s.subs.push(sub);
    }
    s.rules.push({ key: g.key, card: g.card, subId: sub.id });
    if (s.groupMeta) delete s.groupMeta[g.id];
    log(s, 'Разбор', `${g.raw}, ${g.count} ${plural(g.count, 'списание', 'списания', 'списаний')}: это ${sub.name}`, sub.id);
    if (a.drop === true) toCancel(s, sub, leadOf(s, s.people.find(p => p.id === sub.ownerId).team), 'Наш, но больше не нужен');
  },
  decide(s, a) {
    const req = need(s.requests.find(r => r.id === a.id && r.status === 'pending'), 'По этой заявке уже ответили');
    const who = s.people.find(p => p.id === req.ownerId);
    need(a.ok !== true || who.status === 'active', `${who.name} больше не работает. Откажите, пусть заявку подаст новый хозяин`);
    req.status = a.ok === true ? 'approved' : 'declined';
    log(s, a.by === 'director' ? 'Директор' : 'Бухгалтер', `${req.name}: ${a.ok === true ? 'покупка согласована' : 'отказ'}`, a.ok === true ? open(s, req) : null);
  },
  /** Крипта и личные карты в выписку не попадают: такой платёж вносят руками. */
  pay(s, a) {
    const name = str(a.name, 60, 'Напишите, за что платили'), team = findTeam(s, a.team).name;
    need(['крипта', 'личная карта'].includes(a.how), 'Выберите, чем платили');
    need(Number.isInteger(a.amount) && a.amount > 0 && a.amount <= 1e8, 'Сумма должна быть числом больше нуля');
    need(typeof a.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(a.date) && !isNaN(Date.parse(a.date)) && a.date <= today(s) && a.date > addDays(today(s), -365), 'Укажите дату платежа, не позже сегодняшней');
    const tx = { date: a.date, amount: a.amount, raw: name, card: a.how, key: merchantKey(name) };
    s.tx.push(tx);
    const g = classify(s).groups.find(x => x.tx.includes(tx));
    if (g && g.basis !== 'manual') Object.assign(meta(s, g.id), { team, at: today(s) });
    log(s, 'Бухгалтер', `${name}, ${usd(a.amount)}: внесли вручную, ${a.how}`);
  },
  import(s, a) {
    let parsed;
    try { parsed = parseStatement(str(a.csv, 1e6, 'Файл пустой')); } catch (e) { throw e instanceof UserError ? e : new UserError(e.message); }
    const far = addDays(today(s), LIMITS.futureDays); // опечатка в годе сдвинула бы «сегодня» для всех расчётов
    for (const t of parsed.tx) if (t.date > far) parsed.errors.push({ line: 0, text: `${t.date} ${t.raw}` });
    parsed.tx = parsed.tx.filter(t => t.date <= far);
    need(parsed.tx.length, 'Не прочитали ни одной строки. Нужны даты вида 31.12.2026 и суммы в долларах');
    need(s.tx.length + parsed.tx.length <= 6000, 'В демо помещается до 6000 операций');
    const r = importTx(s, parsed.tx);
    const end = parsed.tx.map(t => t.date).sort().at(-1);
    // full: пришли данные по всем картам сразу. Карта без платежей тогда тоже считается проверенной.
    if (s.cover) for (const c of new Set(a.full === true ? Object.keys(s.cover) : parsed.tx.map(t => t.card))) if (isCard(c) && !(s.cover[c] > end)) s.cover[c] = end;
    if (a.bank) (s.bank ??= {})[a.bank.month] = a.bank.cards;
    log(s, 'Карты', `Новых платежей: ${r.added}`);
    return { ...r, errors: parsed.errors.slice(0, 20), errorCount: parsed.errors.length };
  },

  // ---------- сисадмин ----------
  done(s, a) {
    const sub = findSub(s, a.id), rate = itemOf(s, a.id).rate;
    need(sub.status === 'to_cancel' || itemOf(s, a.id).verdict === 'alarm', 'Сначала нужно решение об отключении');
    need(!sub.critical || a.confirmed === true, 'Сначала снимите копию данных и подтвердите это');
    Object.assign(sub, { status: 'cancelled', cancelledAt: today(s), savedRate: rate, blockedAt: null });
    log(s, 'Сисадмин', 'Отменил у поставщика. Проверим, не спишут ли снова', sub.id);
  },
  blocked(s, a) {
    const sub = findSub(s, a.id);
    need(sub.status === 'to_cancel' || itemOf(s, a.id).verdict === 'alarm', 'Сначала нужно решение об отключении');
    sub.status = 'to_cancel'; sub.blockedAt = today(s); sub.askedAt = null;
    log(s, 'Сисадмин', 'Не могу зайти в аккаунт, нужен доступ', sub.id);
  },
  leave(s, a) {
    const p = activePerson(s, a.id), team = s.teams.find(t => t.leadId === p.id);
    if (team) {
      const next = activePerson(s, a.newLeadId);
      need(next.id !== p.id && next.team === team.name, 'Выберите нового руководителя из этой же команды');
      team.leadId = next.id;
    }
    p.status = 'left'; p.leftAt = today(s);
    const own = s.subs.filter(x => x.ownerId === p.id && x.status === 'active');
    for (const x of own) x.askedAt = null; // вопрос теперь другой, спросим заново
    log(s, 'Сисадмин', `${p.name} больше не работает. Сервисов без ответственного: ${own.length}`);
    return { count: own.length };
  },
};

/** from: с какого дня списания относятся к этой покупке. */
function open(s, req, from = today(s)) {
  const now = today(s), fields = {
    critical: req.critical === true || hint(merchantKey(req.name))?.critical === true, kind: 'team', shared: false, period: req.period, ownerId: req.ownerId, price: req.price,
    status: 'active', trialEnd: addDays(now, LIMITS.trialDays), askedAt: null, keptUntil: null, cancelledAt: null, savedRate: null, blockedAt: null,
  };
  // Вернулись к отключённому сервису: продолжаем ту же запись, иначе новое списание выглядело бы как «отменили, а деньги идут».
  const old = s.subs.find(x => x.status === 'cancelled' && x.name.toLowerCase() === req.name.toLowerCase());
  const sub = old ? Object.assign(old, fields) : { id: newId(s, 's'), name: req.name, ...fields };
  if (!old) s.subs.push(sub);
  // Первое списание узнаем сами: покупка объявлена заранее.
  const key = merchantKey(req.name), rule = s.rules.find(r => r.key === key && !r.card);
  if (rule) Object.assign(rule, { subId: sub.id }); else s.rules.push({ key, card: '', subId: sub.id, from });
  return sub.id;
}

/** То, что происходит само с ходом времени. Возвращает true, если состояние изменилось. */
export function tick(s) {
  let changed = false;
  for (const req of s.requests) {
    if (req.status !== 'pending' || req.due >= today(s)) continue;
    const works = s.people.find(p => p.id === req.ownerId).status === 'active';
    // Бухгалтер промолчал. Недорогое команда покупает, чтобы работа не встала, крупное решает директор.
    if (works && req.price > LIMITS.silentMax) {
      if (!req.toDirector) { req.toDirector = changed = true; log(s, 'Сервис', `${req.name}: бухгалтер не ответил до ${ruDate(req.due)}, решает директор`); }
      continue;
    }
    req.status = works ? 'silent' : 'declined'; changed = true;
    log(s, 'Сервис', works ? `${req.name}: бухгалтер не ответил до ${ruDate(req.due)}, можно покупать` : `${req.name}: заявку закрыли, сотрудник ушёл`, works ? open(s, req, addDays(req.due, 1)) : null);
  }
  const { items, groups, now } = classify(s);
  for (const i of items) {
    const sub = s.subs.find(x => x.id === i.id);
    if (i.question && !sub.askedAt) { sub.askedAt = now; changed = true; }
    if (!i.question && sub.askedAt) { sub.askedAt = null; changed = true; }
  }
  for (const g of groups) if (g.team && !g.askedAt) { meta(s, g.id).at = now; changed = true; }
  return changed;
}

export function run(state, type, args) {
  if (!Object.hasOwn(COMMANDS, type)) throw new UserError('Неизвестное действие');
  const result = COMMANDS[type](state, args ?? {});
  tick(state);
  return result;
}
