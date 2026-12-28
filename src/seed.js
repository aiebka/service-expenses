// Вымышленная компания: 80 сотрудников, около 60 получателей платежей, выписка за полгода.
// Люди, карты и число мест придуманы, тарифы настоящие: списание = количество × цена с сайта поставщика.
// Источники и дата проверки: docs/prices.md. Счета в евро и рублях пересчитаны по курсу декабря 2026.
import { tick } from './commands.js';
import { addDays, addMonths, closedMonth, isCard, isCritical, merchantKey } from './domain.js';

const M = 'Артём Денис Кирилл Максим Никита Роман Илья Тимур Егор Павел Глеб Марк Антон Степан Лев Олег Вадим Даниил Игорь Фёдор'.split(' ');
const F = 'Анна Мария Дарья Алина Софья Вера Полина Ксения Юлия Ольга Ева Нина Лидия Марина Яна Елена Инна Кира Рита Майя'.split(' ');
const S = 'Котов Лебедев Зорин Громов Белов Фомин Жуков Панов Крылов Орлов Титов Гусев Быков Серов Рыбин Ершов Юдин Носов Савин Блинов Дроздов Калинин Шилов Воронов Мишин Лаптев Суворов Ларин Есин Чернов Давыдов Горин Родин Власов Маслов Уваров Седов Климов Субботин Панин'.split(' ');
const TEAMS = [['Баинг PWA', 16], ['Influence', 12], ['Баинг Google', 8], ['Дизайн и motion', 12], ['Разработка', 10], ['Фарм и интеграция', 8], ['BizDev и sales', 6], ['HR и PR', 4], ['Финансы и операции', 4]];

function makePeople() {
  const people = [];
  for (const [team, n] of TEAMS) for (let k = 0; k < n; k++) {
    const i = people.length, female = i % 2 === 1, h = i >> 1;
    people.push({
      id: `p${i + 1}`, team, status: 'active', leftAt: null,
      name: female ? `${F[h % F.length]} ${S[(h * 7 + 3) % S.length]}а` : `${M[h % M.length]} ${S[h % S.length]}`,
    });
  }
  const left = [['Руслан Агеев', 'Баинг PWA', '2026-10-12'], ['Диана Мельник', 'Дизайн и motion', '2026-11-02'], ['Семён Баранов', 'Разработка', '2026-09-21'], ['Алёна Ким', 'Influence', '2026-11-30']];
  left.forEach(([name, team, leftAt], i) => people.push({ id: `x${i + 1}`, name, team, status: 'left', leftAt }));
  return people;
}

const CARDS = [['6993', 'Баинг PWA', 'Баинг Google'], ['2231', 'Influence'], ['7752', 'Дизайн и motion'], ['1902', 'Разработка'], ['5633', 'Финансы и операции'], ['9782', 'Фарм и интеграция'], ['1105', 'BizDev и sales'], ['3750', 'HR и PR']];
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

const EUR = 1.07, RUB = 1 / 82.76;
/** Цена за единицу × количество по месяцам. Одно число означает «столько же каждый месяц», from: с какого месяца платят. */
const x = (price, n, from = 0) => MONTHS.map((_, i) => (i < from ? 0 : Math.round(price * (Array.isArray(n) ? n[i] : n) * 100) / 100));
const only = (i, v) => MONTHS.map((_, k) => (k === i ? Math.round(v * 100) / 100 : 0));

// имя, категория, тип, хозяин (команда:номер или id ушедшего), карта, строка в выписке, день, списания по месяцам в $, тариф, остальное
const KNOWN = [
  ['Hetzner', 'hosting', 'team', 'Разработка:3', '1902', 'HETZNER ONLINE GMBH', 1, x(259 * EUR, [3, 6, 6, 6, 7, 7]), '7 серверов AX102 по €259'],
  ['AWS', 'hosting', 'team', 'Разработка:2', '1902', 'AWS EMEA', 3, x(147.17, [3, 3, 5, 6, 9, 9]), '9 машин m7i.xlarge по $147,17'],
  ['Cloudflare', 'hosting', 'team', 'Разработка:4', '1902', 'CLOUDFLARE', 23, x(250, 1), 'Business, 1 домен'],
  ['Vultr, тестовый сервер', 'hosting', 'team', 'Разработка:5', '1902', 'VULTR', 8, x(40, 2), '2 сервера, 4 vCPU и 8 ГБ, по $40'],
  ['Keitaro', 'tracker', 'team', 'Баинг PWA:8', '6993', 'KEITARO TRACKER', 23, x(129 * EUR, 1), 'Expert, €129'],
  ['Binom', 'tracker', 'team', 'Баинг Google:6', '6993', 'BINOM ORG', 4, x(149, 1), 'Binom v2'],
  ['Voluum', 'tracker', 'team', 'Influence:5', '2231', 'VOLUUM', 8, x(349, 1, 2), 'Scale'],
  ['Dolphin Anty', 'tracker', 'team', 'Фарм и интеграция:3', '9782', 'DOLPHIN ANTY', 21, [159, 199, 219, 319, 339, 339], 'Team $159 и 9 доп. пользователей по $20'],
  ['AdsPower', 'tracker', 'personal', 'x1', '6993', 'FS *ADSPOWER', 8, x(61, 1), 'Business, 200 профилей'],
  ['Proxyline', 'proxy', 'team', 'x1', '6993', '2CO.COM*PROXYLINE', 2, x(1.5, [100, 120, 140, 170, 180, 270]), '270 адресов IPv4 по $1,50'],
  ['Bright Data', 'proxy', 'team', 'Фарм и интеграция:2', '9782', 'BRIGHT DATA', 6, [499, 499, 499, 999, 999, 999], 'Пакет за $999'],
  ['BigSpy', 'spy', 'team', 'Баинг Google:7', '6993', 'BIGSPY', 15, x(159, 1), 'Growth'],
  ['Semrush', 'spy', 'team', 'Influence:6', '2231', 'SEMRUSH', 8, [299, 299, 299, 299, 299, 0], 'Pro+'],
  ['AppsFlyer', 'spy', 'team', 'Баинг PWA:5', '6993', 'APPSFLYER', 12, x(0.07, [3000, 7000, 8000, 12000, 12000, 12000]), 'Growth, 12000 конверсий по $0,07'],
  ['Figma', 'design', 'team', 'Дизайн и motion:11', '7752', 'FIGMA* MONTHLY SAN FRANCISCO', 6, [160, 180, 220, 280, 280, 320], 'Professional: 13 мест по $20 и 4 по $15'],
  ['Adobe Creative Cloud', 'design', 'team', 'Дизайн и motion:0', '7752', 'ADOBE *CREATIVE CLOUD', 18, x(99.99, [2, 4, 4, 5, 5, 7]), 'Pro для команд, 7 мест по $99,99'],
  ['Adobe Creative Cloud', 'design', 'team', 'Influence:0', '2231', 'ADOBE *CREATIVE CLOUD', 17, x(99.99, 1, 3), 'Pro для команд, 1 место по $99,99'],
  ['Midjourney', 'ai', 'personal', 'x2', '7752', 'MIDJOURNEY', 1, x(120, 1, 1), 'Mega'],
  ['ChatGPT', 'ai', 'team', 'Финансы и операции:3', '5633', 'OPENAI *CHATGPT BUSINESS', 7, x(25, [17, 22, 29, 35, 44, 46]), 'Business, 46 мест по $25', { shared: true }],
  ['ChatGPT', 'ai', 'personal', 'Разработка:6', '1902', 'OPENAI *CHATGPT SUBSCR', 5, x(20, 1, 1), 'Plus'],
  ['ChatGPT', 'ai', 'personal', 'Фарм и интеграция:1', '9782', 'OPENAI *CHATGPT SUBSCR', 4, x(20, 1, 0), 'Plus'],
  ['ChatGPT', 'ai', 'personal', 'Influence:8', '2231', 'OPENAI *CHATGPT SUBSCR', 27, x(20, 1, 1), 'Plus'],
  ['ElevenLabs', 'ai', 'team', 'Influence:10', '2231', 'ELEVENLABS IO', 23, x(99, 1, 4), 'Pro', { trialEnd: '2026-12-23', askedAt: '2026-12-19' }],
  ['Kling', 'ai', 'team', 'Дизайн и motion:3', '7752', 'KLING AI', 5, x(80.96, 1, 5), 'Premier', { trialEnd: '2027-01-02' }],
  ['HeyGen', 'ai', 'team', 'Influence:1', '2231', 'HEYGEN', 13, x(149, 1), 'Business'],
  ['Cursor', 'dev', 'team', 'Разработка:9', '1902', 'CURSOR AI', 23, x(40, [3, 4, 5, 5, 9, 9]), 'Teams, 9 мест по $40'],
  ['GitHub', 'dev', 'team', 'Разработка:8', '1902', 'GITHUB', 24, x(23, 10), 'Team и Copilot Business, 10 мест по $23'],
  ['JetBrains', 'dev', 'team', 'Разработка:1', '1902', 'JETBRAINS', 11, only(4, 979 * 2), 'All Products Pack на год, 2 места по $979', { period: 'year' }],
  ['Zoom', 'office', 'team', 'BizDev и sales:5', '5633', 'ZOOM US', 2, only(4, 219.96 * 8), 'Business на год, 8 мест по $219,96', { period: 'year', shared: true }],
  ['Slack', 'office', 'team', 'Финансы и операции:2', '5633', 'SLACK', 27, x(8.75, [59, 60, 61, 66, 68, 80]), 'Pro, 80 мест по $8,75', { shared: true }],
  ['Miro', 'office', 'team', 'x4', '2231', 'MIRO', 14, x(10, [8, 8, 10, 13, 18, 19]), 'Starter, 19 мест по $10'],
  ['Google Workspace', 'office', 'team', 'Финансы и операции:0', '5633', 'GOOGLE *WORKSPACE', 24, x(8.4, [61, 62, 64, 68, 69, 80]), 'Starter, 80 мест по $8,40', { critical: true, shared: true }],
];

// Половина получателей, которых бухгалтер не узнаёт. Три из них без тарифа: за такими названиями продавца не видно, в этом и беда.
const UNKNOWN = [
  ['XK7 DIGITAL', '9782', 22, x(395, 1, 2)],
  ['BLUE OAK HOLDINGS', '1902', 22, x(245, 1, 2)],
  ['KTR SERVICES LTD', '2231', 28, x(440, 1)],
  ['PADDLE.NET* OCTOBROWSER', '6993', 26, x(EUR, [79, 79, 169, 169, 169, 169])], // Base €79, затем Team €169
  ['PROXY SELLER', '6993', 19, x(1.53, [80, 90, 110, 130, 140, 190])], // адреса IPv4 по $1,53
  ['SMSPVA', 'крипта', 17, [90, 120, 145, 165, 165, 170]], // пополнение баланса криптой: банк его не видит, внесли вручную
  ['ADSPY COM', '6993', 23, x(149, 1)],
  ['ADHEART', '6993', 18, x(89, 1, 3)],
  ['ANSTREX', '9782', 20, x(79.99, 1)],
  ['SPYPUSH', '6993', 14, x(99, 1, 2)],
  ['MULTILOGIN SOFTWARE', '9782', 23, x(40, 1, 1)], // Business 100
  ['NAMECHEAP', '1902', 14, x(12.08, [3, 9, 11, 12, 12, 14])],
  ['GODADDY', '9782', 26, x(23.19, 3)], // домены .com: новые и продление
  ['DIGITALOCEAN', '9782', 13, x(48, 3)], // 4 vCPU и 8 ГБ
  ['OVH SAS', '1902', 27, x(136, 1)],
  ['MAILGUN', '1902', 15, x(35, 1)],
  ['ONESIGNAL', '1902', 9, x(19 + 0.004 * 25000, 1)], // Growth и 25000 веб-подписчиков
  ['ANTHROPIC CLAUDE', '1902', 27, x(25, [7, 10, 12, 12, 14, 18])], // Team, места по $25
  ['RUNWAY ML', '7752', 22, x(95, 1, 3)], // Max
  ['MAGNIFIC FREEPIK', '7752', 14, x(45, 1)],
  ['ENVATO', '7752', 11, x(39, 1)],
  ['CANVA', '2231', 24, x(25, 2)],
  ['CAPCUT', '2231', 20, x(19.99, 7)],
  ['NOTION LABS', '1105', 1, x(12, [7, 8, 9, 9, 12, 18])], // Plus, места по $12
  ['LOOM', '1105', 2, [60, 60, 60, 60, 72, 72]], // 4 места: с 26 октября подорожал с $15 до $18
  ['CALENDLY', '1105', 13, x(12, 6)],
  ['TELEGRAM PREMIUM', '9782', 27, x(4.99, 25)],
  ['HH EMPLOYER', '3750', 6, x(4725 * RUB, [2, 1, 2, 3, 1, 1])], // вакансии «Стандарт» по 4 725 ₽
];
const ADS = [['FACEBK ADS', '6993', 20, [111000, 120200, 125900, 136800, 147700, 148900]], ['GOOGLE ADS', '6993', 3, [30500, 49600, 55700, 69300, 73100, 74100]]];

const day = (month, d) => `${month}-${String(Math.min(d, new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate())).padStart(2, '0')}`;

/** Меняем вместе с демо-данными: старые копии браузер заменит новыми сам. */
export const DATA = 3;

export function seed() {
  const people = makePeople();
  const byTeam = ref => (ref.startsWith('x') ? ref : people.filter(p => p.team === ref.split(':')[0] && p.status === 'active')[+ref.split(':')[1]].id);
  const state = {
    data: DATA, seq: 0, people, teams: TEAMS.map(([name]) => ({ name, leadId: people.find(p => p.team === name).id })), groupMeta: {},
    cards: CARDS.map(([last4, ...teams]) => ({ last4, teams })), subs: [], rules: [], tx: [], requests: [], log: [],
    cover: Object.fromEntries(CARDS.map(([last4]) => [last4, '2026-12-28'])),
  };
  const charge = (raw, card, d, amounts) => amounts.forEach((v, i) => v && state.tx.push({ date: day(MONTHS[i], d), amount: Math.round(v * 100), raw, card, key: merchantKey(raw) }));
  for (const [name, category, kind, owner, card, raw, d, amounts, plan, extra] of KNOWN) {
    const id = `s${++state.seq}`;
    state.subs.push({ id, name, category, critical: isCritical(category, kind), kind, period: 'month', ownerId: byTeam(owner), status: 'active', plan, ...extra });
    state.rules.push({ key: merchantKey(raw), card, subId: id });
    charge(raw, card, d, amounts);
  }
  for (const u of UNKNOWN) charge(...u);
  for (const a of ADS) { state.rules.push({ key: merchantKey(a[0]), card: a[1], ignore: true }); charge(...a); }
  // Возврат: уменьшает расход месяца, но отменой не считается.
  state.tx.push({ date: '2026-11-25', amount: -20_00, raw: 'FIGMA* MONTHLY SAN FRANCISCO', card: '7752', key: merchantKey('FIGMA* MONTHLY SAN FRANCISCO') });

  const sub = name => state.subs.find(s => s.name === name);
  const person = id => people.find(p => p.id === id).name;
  // Рабочие сервисы подтверждены на 90 дней вперёд в разные недели. Без даты остаются пробные, личные дубли и сервисы ушедших.
  state.subs.forEach((s, i) => { if (s.kind === 'team' && !s.trialEnd && !s.ownerId.startsWith('x')) s.keptUntil = addDays('2027-02-11', i * 5 % 45); });
  state.subs.filter(s => s.name === 'Adobe Creative Cloud')[1].keptUntil = null;
  Object.assign(sub('BigSpy'), { keptUntil: '2026-12-12', askedAt: '2026-12-13' });
  Object.assign(sub('Vultr, тестовый сервер'), { status: 'to_cancel', decidedAt: '2026-12-24' });
  state.groupMeta['SMSPVA|крипта'] = { team: 'Фарм и интеграция' }; // бухгалтер указал команду, когда вносил
  Object.assign(sub('Semrush'), { status: 'cancelled', cancelledAt: '2026-11-09', savedRate: 299_00 });
  // Отмену «забыл» поставщик: это покажут январские платежи.
  Object.assign(sub('HeyGen'), { status: 'cancelled', cancelledAt: '2026-12-19', savedRate: 149_00 });

  const asker = people.find(p => p.team === 'Баинг Google' && p.status === 'active');
  state.requests.push({ id: `r${++state.seq}`, name: 'Octo Browser Advanced', category: 'tracker', price: 352_03, rate: 352_03, period: 'month', purpose: 'Нужно больше 600 профилей под новый гео', ownerId: asker.id, team: asker.team, status: 'pending', why: ['Дороже $150 в месяц', 'Уже платим за Octo Browser, $180,83'], createdAt: '2026-12-28', due: '2026-12-29' });
  state.log = [
    { at: '2026-12-28', who: 'Карты', text: 'Подключены карты, есть платежи с июля' },
    { at: '2026-12-24', who: person(state.teams.find(t => t.name === 'Разработка').leadId), text: 'Vultr, тестовый сервер: не нужен, проект закрыт' },
    { at: '2026-12-19', who: 'Сисадмин', text: 'HeyGen отменён у поставщика. Проверим, не спишут ли снова' },
    { at: '2026-11-09', who: 'Сисадмин', text: 'Semrush отменён у поставщика. Проверим, не спишут ли снова' },
  ];
  // Итоги банка храним отдельно от платежей: потеряем строку, и сверка это покажет.
  state.bank = Object.fromEntries(MONTHS.map(m => [m, cardTotals(state.tx.filter(t => t.date.startsWith(m)))]));
  tick(state);
  return state;
}

const cardTotals = list => list.filter(t => isCard(t.card)).reduce((a, t) => ({ ...a, [t.card]: (a[t.card] ?? 0) + t.amount }), {});

/** Демо-банк: платежи по картам за следующий месяц. Учитывает отмены, но HeyGen списывает деньги несмотря на отмену. */
export function nextStatement(state) {
  const next = addMonths(closedMonth(state) + '-01', 1).slice(0, 7);
  const rules = state.rules, rows = [];
  const subOf = t => { const r = rules.find(x => x.key === t.key && x.card === t.card) ?? rules.find(x => x.key === t.key && !x.card); return r && state.subs.find(s => s.id === r.subId); };
  for (const t of state.tx) {
    if (t.amount <= 0 || !isCard(t.card)) continue; // крипты в выписке нет
    const s = subOf(t), date = addMonths(t.date, s?.period === 'year' ? 12 : 1);
    if (!date.startsWith(next)) continue;
    if (s?.status === 'cancelled' && !(s.name === 'HeyGen' && next === '2027-01')) continue;
    rows.push([date, t.amount, t.raw, t.card]);
  }
  const cardOf = s => { const team = state.people.find(p => p.id === s.ownerId).team; return state.cards.find(c => c.teams.includes(team))?.last4 ?? '5633'; };
  for (const s of state.subs) {
    if (s.price && s.status !== 'cancelled' && !state.tx.some(t => subOf(t) === s)) rows.push([day(next, 9), s.price, s.name.toUpperCase(), cardOf(s)]);
  }
  if (next === '2027-01') rows.push(['2027-01-13', 30_00, 'SUNO AI INC', '2231'], ['2027-01-31', 23_00, 'GITHUB', '1902']);
  rows.sort((a, b) => a[0].localeCompare(b[0]));
  const ru = d => d.split('-').reverse().join('.');
  const csv = ['Дата;Сумма;Описание;Карта', ...rows.map(([d, a, raw, card]) => `${ru(d)};-${(a / 100).toFixed(2).replace('.', ',')};${raw};${card}`)].join('\n');
  return { month: next, cards: cardTotals(rows.map(([, amount, , card]) => ({ amount, card }))), csv: '\uFEFF' + csv + '\n' };
}
