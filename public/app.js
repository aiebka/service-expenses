const $ = s => document.querySelector(s);
const main = $('#main'), dlg = $('#dlg');
let V, space, open = null, find = '';

// ---------- вспомогательное ----------
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const put = v => (Array.isArray(v) ? v.map(put).join('') : v instanceof Html ? v.s : v === false || v == null ? '' : esc(v));
const h = (s, ...v) => new Html(s.reduce((a, x, i) => a + put(v[i - 1]) + x));
const usd = c => (c < 0 ? '−' : '') + '$' + (Math.abs(c) / 100).toLocaleString('ru-RU', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const round = c => usd(Math.round(c / 100) * 100);
const GEN = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const IN = 'январе феврале марте апреле мае июне июле августе сентябре октябре ноябре декабре'.split(' ');
const NOM = 'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ');
const mi = m => Number(m.slice(5, 7)) - 1;
const date = d => (d ? `${Number(d.slice(8))} ${GEN[mi(d)]}` : '');
const plural = (n, a, b, c) => { const x = n % 100, y = n % 10; return x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c; };
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
const by = id => V.items.find(i => i.id === id);
const count = (n, a, b, c) => `${n} ${plural(n, a, b, c)}`;

function toast(text, bad) {
  const t = $('#toast'); t.textContent = text; t.className = bad ? 'on bad' : 'on';
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), 5000);
}
// На GitHub Pages сервера нет: те же правила работают прямо в браузере.
const LOCAL = 'local' in document.documentElement.dataset ? await import('../src/browser.js') : null;
async function call(path, body) {
  if (LOCAL) return LOCAL.local(path.split('/')[2], body);
  let r;
  try { r = await fetch('/api/spaces' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('Нет связи с сервером. Проверьте интернет и повторите'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error ?? 'Сервер не ответил'), { status: r.status });
  return d;
}
async function act(type, args = {}) {
  const d = await call(`/${space}/${type}`, args);
  V = d.view; render(); return d.result;
}

// ---------- общее ----------
const btn = (label, act, id, cls = '') => h`<button class="btn ${cls}" data-do="${act}" data-id="${id}">${label}</button>`;
const service = i => h`<button class="name" data-do="card" data-id="${i.id}">${i.name}</button>`;
const teamOf = name => V.teams.find(t => t.name === name);
const optionsOf = (people, sel) => people.map(p => h`<option value="${p.id}" ${p.id === sel ? new Html('selected') : ''}>${p.name}</option>`);
/** Сначала своя команда, потом остальные. */
const peopleOptions = (first, sel) => [...V.teams].sort((a, b) => (b.name === first) - (a.name === first)).map(t => h`<optgroup label="${t.name}">${optionsOf(t.people, sel)}</optgroup>`);
const teamPath = t => `#lead/${V.teams.map(x => x.name).sort().indexOf(t.name)}`;
const byIds = l => l.map(by);
const todo = () => V.items.filter(i => i.verdict === 'todo' && !i.blocked).sort((a, b) => (a.next ?? '9').localeCompare(b.next ?? '9'));

// ---------- директор ----------
/** Крипту и личные карты вносят словами, у остальных платежей номер карты. */
const paidBy = c => (/^\d+$/.test(c) ? `карта ${c}` : c || 'карта не указана');
const groupName = g => h`<button class="name" data-do="group" data-id="${g.id}">${g.hint?.name ?? g.raw}</button>`;
/** За что платёж. Чего не знаем, то и пишем: назначение не угадываем. */
const groupNote = g => (g.hint ? '' : `Продавец не опознан, платим с ${GEN[mi(g.first)]}`);
const waits = i => (i.late ? `Нет ответа, срок был ${date(i.due)}: ${i.lead}` : `Решит ${i.lead} до ${date(i.due)}`);
function director() {
  const alarms = V.items.filter(i => i.verdict === 'alarm'), cut = V.items.filter(i => i.verdict === 'cut'), big = V.requests.filter(r => r.status === 'pending' && r.toDirector);
  const spends = t => t.months.some(Boolean), idle = V.teams.filter(t => !spends(t)), n = V.months.length;
  // Высота столбиков у всех строк в одном масштабе, чтобы команды можно было сравнивать между собой.
  const max = Math.max(...[...V.teams, V.common, ...V.split].flatMap(x => x.months), 1), short = m => NOM[mi(m)].slice(0, 3);
  const cells = (list, bars) => list.map((c, k) => h`<td class="n mon ${k === n - 1 ? 'now' : ''}" data-m="${short(V.months[k].month)}">${bars && h`<i style="height:${(c / max * 1.9).toFixed(2)}rem"></i>`}<span><span class="cur">$</span>${round(c).replace('$', '')}</span></td>`);
  const line = (key, name, sub, people, x, inside) => h`<tr class="team ${open === key ? 'open' : ''}"><td class="whose"><button class="fold" data-do="fold" data-id="${key}" aria-expanded="${open === key}"><b>${name}</b><span>${sub}${people && h`<span class="phone">, ${people} чел.</span>`}</span></button></td>
    <td class="n ppl">${people}</td>${cells(x.months, true)}</tr>
    ${open === key && h`<tr class="inside"><td colspan="${n + 2}">${inside()}</td></tr>`}`;
  return h`<section class="hero"><h1>${round(V.spent)} на сервисы за ${NOM[mi(V.month)]}</h1>
    <p>${V.delta ? `На ${round(Math.abs(V.delta))} ${V.delta > 0 ? 'больше' : 'меньше'}, чем в ${IN[mi(V.prev)]}.` : `Столько же, сколько в ${IN[mi(V.prev)]}.`} ${cut.length > 0 && h`<button class="link" data-do="tocut">Можно отключить: ${round(V.cut)} в месяц</button>`}</p></section>
  ${alarms.map(i => h`<div class="alarm"><p><b>${i.name}</b> отменили, а ${date(i.last)} снова списали ${usd(i.tx[0].amount)}. Задача у сисадмина.</p></div>`)}
  ${big.length > 0 && h`<h2>Крупная покупка: бухгалтер не ответил, решите вы</h2><ul class="list">${big.map(r => h`<li><div><b>${r.name}</b><p>${r.ownerName}, ${r.team}: ${r.purpose}</p></div><b class="cost">${usd(r.price)}</b><div class="acts">${btn('Разрешить', 'approve', r.id)}${btn('Отказать', 'decline', r.id)}</div></li>`)}</ul>`}
  <h2>Расходы команд по месяцам</h2>
  <div class="sheet"><table class="teams"><thead><tr><th>Команда и руководитель</th><th class="n ppl">Людей</th>${V.months.map((m, k) => h`<th class="n mon ${k === n - 1 ? 'now' : ''}">${short(m.month)}</th>`)}</tr></thead><tbody>
    ${V.teams.filter(spends).map(t => line(t.name, t.name, h`${t.lead.name}${t.overdue > 0 && h`, <em class="red">просрочено ответов: ${t.overdue}</em>`}`, t.people.length, t, () => insideTeam(t)))}
    ${line('common', 'Общие сервисы', 'на всю компанию', '', V.common, () => serviceList(byIds(V.common.items)))}
    ${V.split.filter(spends).map(c => line(`card${c.card}`, `Карта ${c.card}`, c.teams.join(' или ') || 'команда не указана', '', c, () => groupList(c.ids)))}
    <tr class="total"><td class="whose"><b>Всего</b><span class="phone">, ${sum(V.teams, t => t.people.length)} чел.</span></td><td class="n ppl">${sum(V.teams, t => t.people.length)}</td>${cells(V.months.map(m => m.regular))}</tr>
  </tbody></table></div>
  ${idle.length > 0 && h`<p class="note under">${idle.map(t => t.name).join(', ')}: своих сервисов нет, только общие.</p>`}
  ${V.yearlySpent > 0 && h`<p class="note under">Сверх этого ${usd(V.yearlySpent)} ушло разовыми платежами за год.</p>`}
  <h2 id="cut">${cut.length ? `Можно отключить: ${round(V.cut)} в месяц` : 'Лишнего сейчас не видно'}</h2>
  ${cut.length > 0 && h`<p class="note lead-in">Решает руководитель команды. Если он промолчал, можете отключить сами.</p><ul class="list">${cut.map(i => h`<li><div>${service(i)}<span class="tag">${i.asksTeam}</span><p>${i.reasons[0]}</p></div><b class="cost">${round(i.rate)}</b><div class="acts ${i.late ? 'late' : ''}"><span class="wait">${waits(i)}</span>${i.late && btn('Отключить', 'cancel', i.id)}</div></li>`)}</ul>`}
  ${V.going + V.saved > 0 && h`<p class="done"><button class="link" data-do="progress">${[V.saved > 0 && `Уже отключили ${round(V.saved)} в месяц`, V.going > 0 && `ещё ${round(V.going)} отключаем`].filter(Boolean).join(', ').replace(/^е/, 'Е')}</button></p>`}`;
}
const serviceList = list => h`<ul class="svc">${list.map(i => h`<li>${service(i)}<span class="who">${i.owner?.active === false ? `${i.owner.name}, не работает` : i.owner?.name ?? 'нет ответственного'}</span><b>${round(i.rate)}</b>
  <span class="mark">${i.verdict === 'cut' ? h`<em class="red">можно отключить</em>` : i.verdict === 'check' ? h`<em>ждём ответа</em>` : i.status === 'to_cancel' || i.verdict === 'wait' ? h`<em>отключаем</em>` : i.yearly ? h`<em>оплачен за год</em>` : ''}</span></li>`)}</ul>`;
const groupList = ids => h`<ul class="svc">${ids.map(group).filter(g => g.inMonth).map(g => h`<li>${groupName(g)}<span class="who">${g.why || paidBy(g.card)}</span><b>${round(g.inMonth)}</b><span class="mark"></span></li>`)}</ul>`;
function insideTeam(t) {
  return h`${t.items.length > 0 && serviceList(byIds(t.items))}${t.lost.length > 0 && groupList(t.lost)}
    <details><summary>${count(t.people.length, 'сотрудник', 'сотрудника', 'сотрудников')}</summary><p>${t.people.map(p => { const own = V.items.filter(i => i.owner?.id === p.id && i.status === 'active').map(i => i.name); return own.length ? `${p.name} (${own.join(', ')})` : p.name; }).join(', ')}</p></details>`;
}

// ---------- руководитель ----------
const currentTeam = () => { const names = V.teams.map(t => t.name).sort(), n = location.hash.split('/')[1]; return teamOf(names[n] ?? 'Баинг PWA') ?? V.teams[0]; };
function lead() {
  const t = currentTeam(), asks = byIds(t.asks), lost = V.groups.filter(g => t.lost.includes(g.id)), maybe = V.groups.filter(g => t.maybe.includes(g.id)), wait = V.requests.filter(r => r.team === t.name && r.status === 'pending'), all = asks.length + lost.length + maybe.length;
  const others = V.teams.map(x => x.name).sort(), grew = t.total - (t.months.at(-2) ?? t.total);
  return h`<div class="head"><div><p class="who-am">${t.lead.name}, руководитель команды <select id="team" aria-label="Команда">${others.map((n, k) => h`<option value="${k}" ${n === t.name ? new Html('selected') : ''}>${n}</option>`)}</select></p><h1>${round(t.total)} за ${NOM[mi(V.month)]}</h1>
    <p class="who-am">${grew ? `На ${round(Math.abs(grew))} ${grew > 0 ? 'больше' : 'меньше'}, чем в ${IN[mi(V.prev)]}. ` : ''}${all ? `Ждут вашего ответа: ${all}.` : 'Вопросов к вам нет.'}</p></div>
    <button class="btn main" data-do="buy" data-id="${t.name}">Нужен новый сервис</button></div>
  ${asks.length > 0 && h`<h2>Ещё нужны?</h2><ul class="list">${asks.map(i => h`<li><div>${service(i)}<p>${i.reasons[0]}. ${i.late ? h`<em class="red">Срок ответа был ${date(i.due)}</em>` : i.due && `Ответьте до ${date(i.due)}`}</p></div><b class="cost">${usd(i.rate)}</b><div class="acts">${i.blocked ? btn('Доступ выдал', 'access', i.id, 'main') : [btn('Нужен', 'yes', i.id), btn('Не нужен', 'no', i.id)]}</div></li>`)}</ul>`}
  ${lost.length > 0 && h`<h2>Новые в учёте, нужны?</h2><ul class="list">${lost.map(g => h`<li><div>${groupName(g)}<p>${[groupNote(g), g.basis === 'card' ? `Карта ${g.card}` : g.why[0].toUpperCase() + g.why.slice(1)].filter(Boolean).join('. ')}. ${g.late ? h`<em class="red">Срок ответа был ${date(g.due)}</em>` : g.due && `Ответьте до ${date(g.due)}`}</p></div><b class="cost">${usd(g.inMonth)}</b><div class="acts">${btn('Нужен', 'ours', g.id)}${btn('Не нужен', 'drop', g.id)}</div></li>`)}</ul>`}
  ${maybe.length > 0 && h`<h2>С общей карты, ваши?</h2><p class="note lead-in">Картой ${maybe[0].card} платят ${maybe[0].candidates.join(' и ')}. Отметьте свои, и они войдут в ваш расход.</p><ul class="list">${maybe.map(g => h`<li><div>${groupName(g)}<p>Последний платёж ${date(g.last)}</p></div><b class="cost">${usd(g.inMonth)}</b><div class="acts">${btn('Наш', 'mine', g.id)}</div></li>`)}</ul>`}
  ${wait.length > 0 && h`<h2>Ждёт бухгалтера</h2><ul class="list">${wait.map(r => h`<li><div><b>${r.name}</b><p>${r.toDirector ? 'Бухгалтер не ответил в срок, решает директор' : `Ответ до ${date(r.due)}. Не ответит, ${r.price > V.limits.silentMax ? 'решит директор' : 'можно покупать'}`}</p></div><b class="cost">${usd(r.price)}</b><div class="acts"></div></li>`)}</ul>`}
  ${t.manages.length > 0 && h`<h2>Нужны команде</h2><ul class="list">${byIds(t.manages).map(i => h`<li><div>${service(i)}<p>${i.owner.name}. ${i.trialEnd ? `Пробный до ${date(i.trialEnd)}` : `Спросим снова ${date(i.keptUntil)}`}</p></div><b class="cost">${usd(i.rate)}</b><div class="acts">${btn('Не нужен', 'no', i.id)}</div></li>`)}</ul>`}
  ${t.leaving.length > 0 && h`<h2>Отключаем</h2><ul class="list">${byIds(t.leaving).filter(i => !i.blocked).map(i => h`<li><div>${service(i)}<p>Задача у сисадмина</p></div><b class="cost">${usd(i.rate)}</b><div class="acts">${btn('Вернуть', 'yes', i.id)}</div></li>`)}</ul>`}`;
}

// ---------- бухгалтер ----------
/** Каждый платёж сразу в учёте: карта, за что, чей расход и откуда мы это знаем. */
function checkLine() {
  const c = V.check, cards = V.spent + V.yearlySpent - V.manual, extra = V.manual > 0 && ` Ещё ${usd(V.manual)} криптой или личной картой, внесены вручную.`;
  if (!c) return h`<p>Итога от банка за ${NOM[mi(V.month)]} пока нет.</p>`;
  if (c.bad.length) return h`<p><em class="red"><b>Не сходится на ${usd(Math.abs(c.bank - c.ours))}.</b></em> ${c.bad.map(b => `Карта ${b.card}: банк списал ${usd(b.bank)}, у нас ${usd(b.ours)}`).join('. ')}.</p>`;
  return h`<p>Банк списал с карт ${usd(c.bank)}. В учёте: сервисы ${usd(cards)} и реклама ${usd(V.ignored)}. <b class="ok">Сходится.</b>${extra}</p>`;
}
function accountant() {
  const pending = V.requests.filter(r => r.status === 'pending'), quick = V.requests.filter(r => ['auto', 'silent'].includes(r.status)), m = mi(V.month);
  const known = V.items.filter(i => i.paid).map(i => ({ sum: i.paid, name: service(i), note: i.note, card: i.cards.at(-1), team: i.team ?? 'Вся компания', why: i.owner?.active ? i.owner.name : i.lead }));
  const groups = V.groups.filter(g => g.inMonth).map(g => ({ sum: g.inMonth, g, name: groupName(g), note: groupNote(g), card: g.card, team: g.team, why: g.why }));
  const rows = [...known, ...groups].sort((a, b) => !a.team === !b.team ? b.sum - a.sum : a.team ? 1 : -1), none = rows.filter(r => !r.team), all = open === 'all', shown = all ? rows : rows.slice(0, 15);
  const whose = r => r.team ? h`<b>${r.team}</b><p>${r.why}</p>`
    : h`<select data-team="${r.g.id}" aria-label="Чей расход ${r.g.raw}"><option value="">${r.g.candidates.join(' или ') || 'Выберите команду'}</option>${teamsFor(r.g).map(t => h`<option>${t}</option>`)}</select>`;
  const crypto = [...V.items.filter(i => i.status === 'active' && !i.inMonth && i.cards.length && i.cards.every(c => !/^\d+$/.test(c))).map(i => i.name), ...V.groups.filter(g => !g.inMonth && !/^\d+$/.test(g.card)).map(g => g.hint?.name ?? g.raw)];
  return h`<div class="hero"><h1>${usd(sum(rows, r => r.sum))} на сервисы за ${NOM[m]}</h1>${checkLine()}</div>
  ${pending.length > 0 && h`<h2>Просят купить</h2><ul class="list">${pending.map(r => h`<li><div><b>${r.name}</b><p>${r.ownerName}, ${r.team}. ${r.purpose}</p><p>${r.why.filter(w => !w.startsWith('Дороже')).map(w => `${w}. `).join('')}${r.toDirector ? 'Срок прошёл, решает директор' : `Ответьте до ${date(r.due)}, иначе ${r.price > V.limits.silentMax ? 'решит директор' : 'купят без вас'}`}</p></div><b class="cost">${usd(r.price)}</b><div class="acts">${btn('Разрешить', 'approve', r.id)}${btn('Отказать', 'decline', r.id)}</div></li>`)}</ul>`}
  ${quick.length > 0 && h`<h2>Уже купили сами</h2><ul class="list">${quick.map(r => h`<li><div><b>${r.name}</b><p>${r.ownerName}, ${r.team}, ${date(r.createdAt)}</p></div><b class="cost">${usd(r.price)}</b><div class="acts"></div></li>`)}</ul>`}
  <h2>Платежи</h2>${none.length > 0 && h`<p class="note lead-in">Без команды ${usd(sum(none, r => r.sum))}: картой платят две команды. Выберите, чей это расход, дальше запомним.</p>`}
  <ul class="list pays"><li class="cap"><span>За что</span><span>Карта</span><span class="cost">Сумма</span><span>Чей расход</span></li>${shown.map(r => h`<li><div>${r.name}${r.note && h`<p>${r.note}</p>`}</div><span class="card">${/^\d+$/.test(r.card) && h`<span class="phone">карта </span>`}${r.card || 'не указана'}</span><b class="cost">${usd(r.sum)}</b><div>${whose(r)}</div></li>`)}</ul>
  ${rows.length > 15 && h`<p class="done"><button class="link" data-do="fold" data-id="all">${all ? 'Свернуть' : `Показать все ${rows.length}`}</button></p>`}
  <div class="acts gap"><button class="btn" data-do="pay">Добавить платёж криптой или личной картой</button>${LOCAL ? btn('Скачать для Excel', 'csv') : h`<a class="btn" href="/api/spaces/${space}/services.csv">Скачать для Excel</a>`}</div>
  ${crypto.length > 0 && h`<p class="note under">Платили криптой, за ${NOM[m]} ещё не внесли: ${crypto.join(', ')}</p>`}`;
}

// ---------- сисадмин ----------
function admin() {
  const alarms = V.items.filter(i => i.verdict === 'alarm'), jobs = [...alarms, ...todo()], stuck = V.items.filter(i => i.blocked), wait = V.items.filter(i => i.verdict === 'wait');
  const f = find.trim().toLowerCase(), found = f ? V.teams.flatMap(t => t.people.map(p => ({ ...p, team: t.name }))).filter(p => p.name.toLowerCase().includes(f)).slice(0, 6) : [];
  return h`<div class="head"><div><h1>${jobs.length ? `Отменить ${count(jobs.length, 'сервис', 'сервиса', 'сервисов')}` : 'Отменять нечего'}</h1>${!jobs.length && h`<p class="who-am">Задача появится, когда руководитель ответит «Не нужен».</p>`}</div></div>
  ${jobs.length > 0 && h`<ul class="list">${jobs.map(i => h`<li><div>${service(i)}${i.critical && h`<span class="tag">сначала копия данных</span>`}<p>${i.verdict === 'alarm' ? h`<em class="red">Уже отменяли, но ${date(i.last)} снова списали.</em> ` : i.next ? `Спишут ${date(i.next)}, ${paidBy(i.cards.at(-1) ?? '')}. ` : ''}Вход спросить: ${i.owner?.active ? i.owner.name : i.lead}</p></div><b class="cost">${usd(i.rate)}</b><div class="acts">${btn('Отменил', 'done', i.id, 'main')}${btn('Не могу зайти', 'blocked', i.id)}</div></li>`)}</ul>`}
  <h2>Кто-то уходит?</h2><div class="find"><p class="note">Отметьте, и подписки человека сразу попадут к руководителю на решение.</p><input id="find" type="search" placeholder="Имя сотрудника" aria-label="Имя сотрудника" value="${find}" autocomplete="off">
    ${f && h`<ul class="svc">${found.map(p => h`<li><span>${p.name}</span><span class="who">${p.team}</span>${btn('Отметить уход', 'leave', p.id)}</li>`)}${!found.length && h`<li>Никого не нашли</li>`}</ul>`}</div>
  ${stuck.length + wait.length > 0 && h`<h2>Ждём</h2><div class="find"><ul class="svc">${stuck.map(i => h`<li>${service(i)}<span class="who">Доступ даст ${i.lead}</span><b>${usd(i.rate)}</b></li>`)}
    ${wait.map(i => h`<li>${service(i)}<span class="who">Отменили. После ${date(i.next)} проверим, не списали ли снова</span><b>${usd(i.save)}</b></li>`)}</ul></div>`}`;
}

// ---------- каркас ----------
const ROLES = {
  director: ['Директор', director],
  lead: ['Руководитель', lead],
  accountant: ['Бухгалтер', accountant],
  admin: ['Сисадмин', admin],
};
const role = () => { const r = location.hash.slice(1).split('/')[0]; return Object.hasOwn(ROLES, r) ? r : 'director'; };
function render() {
  const r = role(), keep = document.activeElement?.id, at = document.activeElement?.selectionStart, did = document.activeElement?.dataset;
  $('#nav').innerHTML = '<span>Смотреть как:</span>' + put(Object.entries(ROLES).map(([k, [name]]) => h`<a href="${k === 'lead' ? teamPath(currentTeam()) : '#' + k}" ${k === r ? new Html('aria-current="page"') : ''}>${name}</a>`));
  main.innerHTML = put(ROLES[r][1]());
  if (keep === 'find' && $('#find')) { $('#find').focus(); $('#find').setSelectionRange(at, at); }
  else if (did?.do === 'fold') [...main.querySelectorAll('[data-do=fold]')].find(b => b.dataset.id === did.id)?.focus();
}

// ---------- окна ----------
/** Окно с формой. onOk получает поля; ошибка сервера остаётся в окне, введённое не теряется. */
function ask(title, body, ok, onOk, cls = 'main') {
  dlg.innerHTML = put(h`<form><h2>${title}</h2>${body}<p class="err" role="alert" hidden></p><div class="end"><button type="button" class="btn" data-do="close">Закрыть</button>${ok && h`<button class="btn ${cls}" value="ok">${ok}</button>`}</div></form>`);
  const form = dlg.querySelector('form');
  form.onsubmit = async e => {
    e.preventDefault();
    if (!onOk) return dlg.close();
    const b = form.querySelector('[value=ok]'); b.disabled = true;
    try { if (await onOk(Object.fromEntries(new FormData(form)), form) !== false) dlg.close(); } catch (x) { const p = form.querySelector('.err'); p.textContent = x.message; p.hidden = false; b.disabled = false; }
  };
  if (!dlg.open) dlg.showModal();
}
const picker = (label, name, first, sel) => h`<label><span>${label}</span><select name="${name}" required><option value="">Выберите</option>${peopleOptions(first, sel)}</select></label>`;
/** Сначала команды этой карты, потом остальные. */
const teamsFor = g => [...g.candidates, ...V.teams.map(t => t.name).filter(n => !g.candidates.includes(n)).sort()];
const group = id => V.groups.find(g => g.id === id);
const copyText = t => navigator.clipboard?.writeText(t).catch(() => {});

function assignDialog(g, team, title, needed = false) {
  const leadId = teamOf(team)?.lead.id;
  ask(title, h`<p><b>${g.raw}</b>, ${usd(g.inMonth)} в месяц</p>
    <label><span>Название</span><input name="name" maxlength="60" required value="${g.hint?.name ?? ''}"></label>
    <div class="two"><label><span>Кто пользуется</span><select name="use"><option value="team">Команда</option><option value="personal">Один человек</option><option value="company">Вся компания</option></select></label>${picker('Кто отвечает', 'ownerId', team, leadId)}</div>`,
  'Сохранить', async f => { await act('assign', { groupId: g.id, ...f, needed, critical: !!g.hint?.critical, yearly: g.yearly }); toast(needed ? 'Запомнили. Спросим снова через 90 дней' : 'Запомнили. Нужен ли он, спросим у руководителя'); });
}

const DO = {
  close: () => dlg.close(),
  fold: id => { open = open === id ? null : id; render(); },
  progress() {
    const say = { todo: i => (i.blocked ? `Нет доступа, ждём: ${i.lead}` : 'У сисадмина'), wait: i => `Отменили, проверим после ${date(i.next)}`, saved: () => 'Больше не списывают', alarm: () => 'Отменили, но деньги списали снова', unproven: () => 'Отменили, но платили не картой: сами проверить не можем' };
    const list = V.items.filter(i => say[i.verdict] && (i.save > 0 || ['alarm', 'unproven'].includes(i.verdict))).sort((a, b) => Object.keys(say).indexOf(a.verdict) - Object.keys(say).indexOf(b.verdict));
    ask('Что с отключением', h`<ul class="svc">${list.map(i => h`<li>${service(i)}<span class="who">${say[i.verdict](i)}</span><b>${usd(i.save || i.rate)}</b></li>`)}</ul>`);
  },
  tocut: () => $('#cut').scrollIntoView({ behavior: 'smooth' }),
  cancel: async id => { await act('cancel', { id }); toast('Задача у сисадмина'); },
  yes(id) {
    const i = by(id), t = currentTeam();
    if (i.owner?.active) return DO.sendYes(id);
    ask(`${i.name} нужен`, h`<p>${i.owner ? `${i.owner.name} не работает.` : ''} Кто теперь отвечает за сервис?</p>${picker('Сотрудник', 'ownerId', t.name, t.lead.id)}`, 'Закрепить', async f => { await act('answer', { id, value: 'yes', ...f }); toast('Готово'); });
  },
  sendYes: async id => { await act('answer', { id, value: 'yes' }); if (dlg.open) dlg.close(); toast('Оставили. Спросим снова через 90 дней'); },
  no: async id => { await act('answer', { id, value: 'no' }); if (dlg.open) dlg.close(); toast('Задача у сисадмина. Передумаете: «Вернуть» внизу'); },
  access: async id => { await act('access', { id }); toast('Сисадмин продолжит'); },
  async drop(id) {
    const g = group(id), t = currentTeam();
    await act('assign', { groupId: id, name: g.hint?.name ?? g.raw, use: 'team', ownerId: t.lead.id, critical: !!g.hint?.critical, yearly: g.yearly, drop: true });
    toast('Задача у сисадмина. Передумаете: «Вернуть» внизу');
  },
  ours: id => assignDialog(group(id), currentTeam().name, 'Нужен. Что это за сервис?', true),
  setTeam: async (id, team) => { await act('setTeam', { groupId: id, team, by: role() }); toast(`${team}. Запомнили и для следующих платежей`); },
  mine: id => DO.setTeam(id, currentTeam().name),
  buy(name) {
    const t = teamOf(name);
    ask('Новый сервис', h`<div class="two"><label><span>Какой</span><input name="name" required maxlength="60"></label><label><span>Цена, $</span><input name="price" required inputmode="decimal"></label></div>
      <label><span>Для чего</span><input name="purpose" required maxlength="200"></label>
      <div class="two"><label><span>Оплата</span><select name="period"><option value="month">Каждый месяц</option><option value="year">Сразу за год</option></select></label><label><span>Кому</span><select name="ownerId">${optionsOf(t.people, t.lead.id)}</select></label></div>
      <p class="note">До ${usd(V.limits.autoPrice)} в месяц покупайте сразу, бухгалтер увидит. Дороже: ответит до конца следующего рабочего дня. В этом месяце команде осталось ${usd(Math.max(t.autoLeft, 0))} без согласования.</p>`,
    'Дальше', async f => {
      const price = Math.round(Number(f.price.replace(/[\s$]/g, '').replace(',', '.')) * 100);
      if (!(price > 0)) throw new Error('Цена должна быть числом больше нуля');
      const r = await act('request', { ...f, price });
      ask(r.status === 'auto' ? `${f.name}: можно покупать` : `${f.name}: нужен ответ бухгалтера`, h`<p>${r.status === 'auto' ? `Платите картой команды${t.card ? ` ${t.card}` : ''}, бухгалтер уже видит покупку. К ${date(r.trialEnd)} спросим, нужен ли он дальше.` : `${r.why.join('. ')}. Бухгалтер ответит до ${date(r.due)}. Промолчит, ${Math.round(price) > V.limits.silentMax ? 'решит директор' : 'покупайте без ответа'}.`}</p>`);
      return false;
    });
  },
  group(id) {
    const g = group(id);
    ask(g.hint?.name ?? g.raw, h`<p class="note">В банке: ${g.raw}, ${paidBy(g.card)}. ${count(g.count, 'списание', 'списания', 'списаний')} на ${usd(g.total)}.</p><ul class="svc">${g.tx.map(t => h`<li><span>${date(t.date)}</span><span class="who"></span><b>${usd(t.amount)}</b></li>`)}</ul>
      ${role() !== 'director' && h`<label><span>Чей это расход</span><select name="team" required><option value="">Выберите команду</option>${teamsFor(g).map(t => h`<option ${t === g.team ? new Html('selected') : ''}>${t}</option>`)}</select></label>${role() === 'accountant' && h`<div class="acts">${btn('Это не сервис', 'ignore', id)}</div>`}`}`,
    role() !== 'director' && 'Сохранить', f => DO.setTeam(id, f.team));
  },
  ignore: async id => { await act('assign', { groupId: id, ignore: true }); dlg.close(); toast('Убрали из сервисов'); },
  pay() {
    ask('Крипта или личная карта', h`<div class="two"><label><span>За что</span><input name="name" required maxlength="60"></label><label><span>Сумма, $</span><input name="amount" required inputmode="decimal"></label></div>
      <div class="two"><label><span>Чем платили</span><select name="how"><option value="крипта">Крипта</option><option value="личная карта">Личная карта</option></select></label><label><span>Когда</span><input type="date" name="date" required max="${V.now}" value="${V.now}"></label></div>
      <label><span>Какая команда платила</span><select name="team" required><option value="">Выберите команду</option>${V.teams.map(t => h`<option>${t.name}</option>`)}</select></label>`,
    'Добавить', async f => { await act('pay', { ...f, amount: Math.round(Number(f.amount.replace(/[\s$]/g, '').replace(',', '.')) * 100) }); toast('Добавили'); });
  },
  async month() {
    const r = await act('month');
    toast(`Прошёл месяц, с карт пришло платежей: ${r.added}`);
  },
  approve: async id => { await act('decide', { id, ok: true, by: role() }); toast('Разрешили'); },
  decline: async id => { await act('decide', { id, ok: false, by: role() }); toast('Отказали'); },
  done(id) {
    const i = by(id), go = async (extra = {}) => { await act('done', { id, ...extra }); toast('Готово. Проверим, что больше не списывают'); };
    if (!i.critical) return go();
    ask(`Отменить ${i.name}`, h`<label class="check"><input type="checkbox" required><span>Копия данных снята, на сервисе ничего не работает</span></label>`, 'Отменил', () => go({ confirmed: true }));
  },
  blocked: async id => { await act('blocked', { id }); toast(`Спросим доступ у команды «${by(id).asksTeam}»`); },
  leave(id) {
    const t = V.teams.find(x => x.people.some(p => p.id === id)), p = t.people.find(x => x.id === id), own = V.items.filter(i => i.owner?.id === id && i.status === 'active'), isLead = t.lead.id === id;
    ask(`${p.name} уходит`, h`${own.length ? h`<ul class="svc">${own.map(i => h`<li><span>${i.name}</span><span class="who">решит ${isLead ? 'новый руководитель' : t.lead.name}</span><b>${usd(i.rate)}</b></li>`)}</ul>` : h`<p>Сервисов за этим человеком нет.</p>`}
      ${isLead && h`<label><span>Кто теперь руководит командой</span><select name="newLeadId" required><option value="">Выберите</option>${optionsOf(t.people.filter(x => x.id !== id))}</select></label>`}`,
    'Отметить уход', async f => { await act('leave', { id, ...f }); find = ''; render(); toast('Отметили'); });
  },
  card(id) {
    const i = by(id), live = i.status === 'active';
    ask(i.name, h`${i.reasons.length > 0 && h`<p><b>${i.reasons.join('. ')}</b></p>`}<p class="note">${i.plan && `Тариф: ${i.plan}. `}${i.shared ? 'Общий на компанию' : i.team ?? ''}. Отвечает ${i.owner?.name ?? 'никто'}${i.owner && !i.owner.active ? ' (не работает)' : ''}. ${live && i.keptUntil && !i.question ? `Нужен, спросим снова ${date(i.keptUntil)}. ` : ''}${live && i.next ? `Следующее списание около ${date(i.next)}.` : ''}</p>
      <ul class="svc">${i.tx.map(t => h`<li><span>${date(t.date)}</span><span class="who">${t.raw}</span><b>${usd(t.amount)}</b></li>`)}${!i.tx.length && h`<li>Списаний ещё не было</li>`}</ul>
      ${i.log.length > 0 && h`<h3>Что решали</h3><ul class="log">${i.log.map(l => h`<li>${date(l.at)}. ${l.who}: ${l.text}</li>`)}</ul>`}
      <div class="acts">${live && ['lead', 'accountant'].includes(role()) && btn('Сменить ответственного', 'owner', id)}</div>`);
  },
  owner(id) { const i = by(id); ask(`Кто отвечает за ${i.name}`, picker('Сотрудник', 'ownerId', i.team ?? i.asksTeam), 'Сохранить', async f => { await act('owner', { id, ...f }); toast('Сохранили'); }); },
  journal: () => ask('Журнал', h`<ul class="log">${V.log.map(l => h`<li>${date(l.at)}. <b>${l.who}</b>: ${l.id ? `${by(l.id)?.name}. ` : ''}${l.text}</li>`)}</ul>`),
  reset: () => ask('Начать заново', h`<p>Все решения в этой копии демо сотрутся.</p>`, 'Стереть и начать', async () => { open = null; await act('reset'); location.hash = 'director'; toast('Исходные данные вернулись'); }, 'stop'),
  csv() {
    const { month, csv } = LOCAL.localCsv(), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `services-${month}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  copy: async () => { await copyText(location.href); toast('Ссылка скопирована. По ней откроется эта же копия'); },
};

const showError = e => { const p = dlg.open && dlg.querySelector('.err'); if (p) { p.textContent = e.message; p.hidden = false; } else toast(e.message, true); };
const safe = fn => Promise.resolve().then(fn).catch(showError);

document.addEventListener('click', e => {
  const b = e.target.closest('[data-do]'); if (!b) return;
  b.disabled = true; safe(() => DO[b.dataset.do](b.dataset.id)).finally(() => (b.disabled = false));
});
document.addEventListener('input', e => { if (e.target.id === 'find') { find = e.target.value; render(); } });
document.addEventListener('change', e => {
  if (e.target.dataset.team && e.target.value) safe(() => DO.setTeam(e.target.dataset.team, e.target.value));
  if (e.target.id === 'team') location.hash = `lead/${e.target.value}`;
});
addEventListener('hashchange', () => { open = null; find = ''; if (dlg.open) dlg.close(); render(); scrollTo(0, 0); });

// ---------- запуск ----------
async function start() {
  if (LOCAL) { space = 'local'; V = (await call('/local')).view; return render(); }
  const KEY = 'chey-schet', store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: v => { try { localStorage.setItem(KEY, v); } catch { /* приватный режим */ } } };
  const fromUrl = /^\/w\/([\w-]{16})$/.exec(location.pathname)?.[1];
  for (const id of [fromUrl, store.get()]) {
    if (!id) continue;
    try { V = (await call('/' + id)).view; space = id; break; } catch (e) { if (e.status !== 404) throw e; }
  }
  if (!space) { space = (await call('', {})).id; V = (await call('/' + space)).view; }
  store.set(space);
  history.replaceState(null, '', `/w/${space}${location.hash}`);
  render();
}
start().catch(e => { main.innerHTML = put(h`<h1>Не открылось</h1><p class="lead">${e.message}</p><p style="margin-top:1rem"><a class="btn" href="${LOCAL ? location.pathname : '/'}">Попробовать снова</a></p>`); });
