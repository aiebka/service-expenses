// Сервис без сервера, для GitHub Pages: те же правила, копия данных лежит в браузере посетителя.
import { apply, wind } from './demo.js';
import { DATA, seed } from './seed.js';
import { servicesCsv, view } from './view.js';

const KEY = 'service-expenses';
let memory = null; // если браузер не даёт хранить, копия живёт до закрытия вкладки

function save(state) {
  memory = JSON.stringify(state);
  try { localStorage.setItem(KEY, memory); } catch { /* приватный режим */ }
}
function fresh() { const s = seed(); wind(s); save(s); return s; }
function load() {
  let raw = memory;
  try { raw = localStorage.getItem(KEY) ?? memory; } catch { /* приватный режим */ }
  try {
    const s = JSON.parse(raw);
    if (s?.clock && s.data === DATA) { if (wind(s)) save(s); return s; }
  } catch { /* копия испорчена, заводим новую */ }
  return fresh();
}

/** Ответ того же вида, что у сервера. При ошибке ничего не сохраняем. */
export function local(action, args) {
  if (!action) return { view: view(load()) };
  if (action === 'reset') return { result: null, view: view(fresh()) };
  const state = load(), result = apply(state, action, args);
  save(state);
  return { result, view: view(state) };
}
export const localCsv = () => servicesCsv(load());
