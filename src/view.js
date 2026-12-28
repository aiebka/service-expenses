// Готовая картина для экрана: все суммы считаются здесь, браузер только показывает.
import { LIMITS, classify, isCard, monthly, reconcile } from './domain.js';
import { hint } from './hints.js';

export function view(state) {
  const { now, month, items, groups, ignored } = classify(state);
  const months = monthly(state), last = months.at(-1), prev = months.at(-2) ?? last;
  const person = id => state.people.find(p => p.id === id);
  const byMonth = l => months.map(m => sum(l, i => m.by.get(i.id) ?? 0));
  const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);

  const list = items.map(i => ({
    id: i.id, name: i.name, critical: i.critical, personal: i.kind === 'personal', shared: !!i.shared, yearly: i.yearly, status: i.status,
    plan: i.plan ?? null, team: i.team, asksTeam: i.asksTeam, lead: person(state.teams.find(t => t.name === i.asksTeam).leadId).name,
    due: i.due ?? null, late: !!i.late, keptUntil: i.keptUntil ?? null, question: i.question, blocked: !!i.blockedAt, askedAt: i.askedAt ?? null,
    owner: i.owner && { id: i.owner.id, name: i.owner.name, active: i.owner.status === 'active' },
    verdict: i.verdict, reasons: i.reasons, rate: i.rate, inMonth: i.inMonth, paid: sum(i.tx.filter(t => t.date.startsWith(month)), t => t.amount), note: i.plan ?? state.requests.find(r => r.name === i.name)?.purpose ?? '', save: i.save, last: i.last?.date ?? null, next: i.next, trialEnd: i.trialEnd ?? null,
    cards: [...new Set(i.tx.map(t => t.card))],
    tx: i.tx.slice(-6).reverse().map(t => ({ date: t.date, amount: t.amount, raw: t.raw })),
    log: state.log.filter(l => l.id === i.id).slice(0, 5),
  })).sort((a, b) => b.rate - a.rate);
  const lost = groups.map(({ tx, ...g }) => {
    const h = hint(g.key);
    return { ...g, hint: h, tx: tx.slice(-6).reverse().map(t => ({ date: t.date, amount: t.amount, raw: t.raw })) };
  });

  const auto = state.requests.filter(r => r.status === 'auto' && r.createdAt.slice(0, 7) === now.slice(0, 7));
  const teams = state.teams.map(t => {
    const own = list.filter(i => i.team === t.name), named = lost.filter(g => g.team === t.name), mine = list.filter(i => i.asksTeam === t.name);
    return {
      name: t.name, lead: person(t.leadId), people: state.people.filter(p => p.team === t.name && p.status === 'active').map(p => ({ id: p.id, name: p.name })),
      total: sum([...own, ...named], i => i.inMonth), months: byMonth([...own, ...named]),
      overdue: mine.filter(i => i.question && i.late).length + lost.filter(g => g.team === t.name && g.late).length,
      manages: mine.filter(i => i.status === 'active' && !i.question).map(i => i.id), leaving: mine.filter(i => i.status === 'to_cancel').map(i => i.id),
      items: own.filter(i => i.verdict !== 'saved' || i.inMonth).map(i => i.id),
      asks: mine.filter(i => i.question).map(i => i.id), lost: named.map(g => g.id), maybe: lost.filter(g => !g.team && g.candidates.includes(t.name)).map(g => g.id),
      card: state.cards.find(c => c.teams.includes(t.name))?.last4 ?? null,
      autoLeft: LIMITS.teamAuto - sum(auto.filter(r => r.team === t.name), r => r.rate),
    };
  }).sort((a, b) => b.total - a.total);
  // Карта на две команды: сумма видна отдельной строкой, пока не скажут, чья она.
  const nobody = lost.filter(g => !g.team), split = [...new Set(nobody.map(g => g.card))].map(card => { const l = nobody.filter(g => g.card === card); return { card, teams: l[0].candidates, total: sum(l, g => g.inMonth), months: byMonth(l), ids: l.map(g => g.id) }; });
  const common = list.filter(i => !i.team);
  const save = v => sum(list.filter(i => v.includes(i.verdict)), i => i.save);
  const names = new Set([...list.filter(i => i.inMonth || i.yearly).map(i => i.name), ...lost.map(g => g.hint?.name ?? g.raw)].map(n => n.toLowerCase()));
  return {
    now, month, services: names.size, prev: prev.month, ignored, limits: LIMITS,
    spent: sum(list, i => i.inMonth) + sum(lost, g => g.inMonth), delta: last.regular - prev.regular, yearlySpent: last.month === month ? last.yearly : 0,
    cut: save(['cut']), going: save(['todo', 'wait']), saved: save(['saved']),
    teams, common: { total: sum(common, i => i.inMonth), months: byMonth(common), items: common.map(i => i.id) },
    split, check: reconcile(state, month),
    manual: sum(state.tx.filter(t => t.date.startsWith(month) && t.card && !isCard(t.card)), t => t.amount),
    items: list, groups: lost, months: months.map(({ by, ...m }) => m),
    left: state.people.filter(p => p.status === 'left').map(p => ({ id: p.id, name: p.name, team: p.team, leftAt: p.leftAt, items: list.filter(i => i.owner?.id === p.id && ['active', 'to_cancel'].includes(i.status)).map(i => i.id) })),
    requests: state.requests.map(r => ({ ...r, ownerName: person(r.ownerId).name })), log: state.log.slice(0, 40),
  };
}

/** Список для Excel. Ячейки, похожие на формулы, экранируем. */
export function servicesCsv(state) {
  const v = view(state), cell = x => { const s = String(x ?? ''); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const money = c => (c / 100).toFixed(2).replace('.', ',');
  const rows = [['Сервис', 'Команда', 'Ответственный', 'За месяц, $', 'Карта', 'Состояние'].map(cell)];
  const say = i => i.reasons.join('. ') || 'Вопросов нет';
  for (const i of v.items) rows.push([cell(i.name), cell(i.team ?? 'Общий'), cell(i.owner?.name), money(i.inMonth), cell(i.cards.join(' ')), cell(say(i))]);
  for (const g of v.groups) rows.push([cell(g.hint?.name ?? g.raw), cell(g.team ?? g.candidates.join(' или ')), '', money(g.inMonth), cell(g.card), cell(g.team ? g.why : 'Команда не определена')]);
  return { month: v.month, csv: '\uFEFF' + rows.map(r => r.join(';')).join('\n') + '\n' };
}
