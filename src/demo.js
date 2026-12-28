// Действия над копией демо. Одни и те же на сервере и в браузере.
import { run, tick } from './commands.js';
import { addDays, lastDate } from './domain.js';
import { nextStatement } from './seed.js';

/** Календарь демо: данные кончаются 28 декабря, дальше день в копии идёт вместе с настоящим. */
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

export function apply(state, action, args) {
  const result = action === 'month' ? nextMonth(state) : run(state, action, args);
  wind(state);
  return result;
}
