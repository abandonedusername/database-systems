// The spreadsheet in chapter 1: sort, filter, find and edit, kept in this browser only.
// Any cell takes any text on purpose; that is what the chapter is about.
// Data comes from art-data.js (see tools/sync-sheet.mjs).
import source from './art-data.js';

const [head, ...original] = source;
const widths = [200, 190, 130, 180, 150, 170, 170, 160, 220, 130, 110, 110, 190, 130];
const hash = [...JSON.stringify(source)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
const KEY = 'art-sheet.' + (hash >>> 0).toString(36) + '.edits';
const store = { // localStorage can throw when storage is blocked
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* not saved */ } },
};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
const isNum = v => /^-?\d+(\.\d+)?$/.test(v.trim());
// Like Google Sheets: numbers, then text, blanks always last.
const compare = (a, b, dir) => {
  const kind = v => v.trim() === '' ? 2 : isNum(v) ? 0 : 1;
  const ka = kind(a), kb = kind(b);
  if (ka === 2 || kb === 2) return ka - kb;
  return dir * (ka - kb || (ka ? a.localeCompare(b, 'en', { sensitivity: 'base' }) : a - b));
};

const root = document.getElementById('art-sheet');
let edits = {};
try { edits = JSON.parse(store.get(KEY)) || {}; } catch { /* start clean */ }
const data = original.map((r, i) => r.map((v, c) => edits[i + ',' + c] ?? v));
let sort = null, find = '', view = [], pick = { r: 0, c: 0 }, menu = null, editing = null;
const filters = new Map(); // column -> Set of values shown
const undo = [];

root.textContent = '';
const bar = el('div', 'sheet-bar');
const finder = el('input'); finder.type = 'search'; finder.placeholder = 'Find in any column'; finder.setAttribute('aria-label', 'Find rows with this text');
finder.addEventListener('input', () => { find = finder.value.trim().toLowerCase(); refresh(true); });
const count = el('span', 'sheet-count'); count.setAttribute('role', 'status');
const showAll = button('sheet-btn', 'Show all rows', () => { filters.clear(); find = finder.value = ''; refresh(true); });
const undoBtn = button('sheet-btn', 'Undo', undoLast);
const resetBtn = button('sheet-btn', 'Reset', () => {
  if (resetBtn.dataset.sure) { edits = {}; undo.length = 0; original.forEach((r, i) => { data[i] = [...r]; r.forEach((_, c) => paint(i, c)); }); sort = null; filters.clear(); find = finder.value = ''; save(); calmReset(); refresh(true); }
  else { resetBtn.dataset.sure = 1; resetBtn.textContent = 'Discard my changes?'; setTimeout(calmReset, 4000); }
});
function calmReset() { delete resetBtn.dataset.sure; resetBtn.textContent = 'Reset'; }
const bigBtn = button('sheet-btn', 'Expand', () => expand(!root.classList.contains('big')));
bar.append(el('strong', '', 'Art Data'), finder, showAll, undoBtn, resetBtn, bigBtn, count);
const line = el('div', 'sheet-line'), where = el('b'), what = el('span'); line.append(where, what);
const grid = el('div', 'sheet-grid'); grid.tabIndex = 0; grid.setAttribute('role', 'group');
grid.setAttribute('aria-label', 'Art Data spreadsheet. Arrow keys move between cells, Enter edits.');
const table = el('table'), cols = el('colgroup'), thead = el('thead'), tbody = el('tbody');
cols.append(el('col')); cols.firstChild.style.width = '42px';
const letters = el('tr'), names = el('tr'); letters.append(el('th')); names.append(el('th', '', '1'));
const colBtns = head.map((h, c) => {
  const col = el('col'); col.style.width = (widths[c] || 140) + 'px'; cols.append(col);
  letters.append(el('th', '', String.fromCharCode(65 + c)));
  const b = button('sheet-col', '', e => { e.stopPropagation(); openMenu(c); }), th = el('th'); th.scope = 'col';
  b.append(el('span', '', h), el('i')); b.setAttribute('aria-haspopup', 'dialog'); th.append(b); names.append(th); return b;
});
table.style.width = 42 + head.reduce((s, _, c) => s + (widths[c] || 140), 0) + 'px';
thead.append(letters, names); table.append(cols, thead, tbody); grid.append(table);
const none = el('p', 'sheet-none', 'No rows match.'); grid.append(none);
root.className = 'sheet';
root.append(bar, line, grid, el('p', 'sheet-note', 'Click a column name to sort or filter. Double-click a cell to change it. Changes are saved in this browser, and nobody else sees them.'));

const rows = original.map((_, i) => {
  const tr = el('tr'); tr.append(el('th', '', i + 2));
  head.forEach((_, c) => { const td = el('td'); td.dataset.r = i; td.dataset.c = c; tr.append(td); });
  return tr;
});
const cellAt = (r, c) => rows[r].children[c + 1];
function paint(r, c) {
  const td = cellAt(r, c), v = data[r][c];
  td.textContent = v; td.classList.toggle('num', isNum(v)); td.classList.toggle('changed', (r + ',' + c) in edits);
}
original.forEach((r, i) => r.forEach((_, c) => paint(i, c)));

const passes = (r, skip) => (!find || r.some(v => v.toLowerCase().includes(find))) &&
  [...filters].every(([c, set]) => c === skip || set.has(r[c]));
function refresh(toTop) {
  view = data.map((_, i) => i).filter(i => passes(data[i]));
  if (sort) view.sort((a, b) => compare(data[a][sort.c], data[b][sort.c], sort.dir) || a - b);
  tbody.replaceChildren(...view.map(i => rows[i]));
  none.hidden = view.length > 0;
  count.textContent = view.length === data.length ? `${data.length} rows` : `${view.length} of ${data.length} rows`;
  showAll.disabled = view.length === data.length && !filters.size && !find;
  undoBtn.disabled = !undo.length;
  colBtns.forEach((b, c) => {
    const on = filters.has(c), s = sort?.c === c ? (sort.dir > 0 ? 'ascending' : 'descending') : '';
    b.classList.toggle('on', on); b.lastChild.textContent = (s ? (sort.dir > 0 ? '▲' : '▼') : '') + (on ? ' filtered' : s ? '' : '▾');
    b.setAttribute('aria-label', head[c] + (s ? ', sorted ' + s : '') + (on ? ', filtered' : '') + '. Sort or filter');
    if (s) b.parentNode.setAttribute('aria-sort', s); else b.parentNode.removeAttribute('aria-sort');
  });
  if (toTop) { grid.scrollTop = 0; if (view.length) pick.r = view[0]; }
  select(pick.r, pick.c, false);
}
function select(r, c, scroll = true) {
  tbody.querySelector('.pick')?.classList.remove('pick');
  rows[pick.r].querySelector('.pick')?.classList.remove('pick');
  pick = { r, c };
  const shown = view.includes(r), td = cellAt(r, c);
  where.textContent = shown ? String.fromCharCode(65 + c) + (r + 2) : '';
  what.textContent = shown ? data[r][c] : '';
  if (!shown) return;
  td.classList.add('pick');
  if (!scroll) return;
  const top = td.offsetTop - 55, left = td.offsetLeft - 42; // keep clear of the frozen headings
  if (top < grid.scrollTop) grid.scrollTop = top;
  else if (td.offsetTop + 27 > grid.scrollTop + grid.clientHeight) grid.scrollTop = td.offsetTop + 27 - grid.clientHeight;
  if (left < grid.scrollLeft) grid.scrollLeft = left;
  else if (td.offsetLeft + td.offsetWidth > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = td.offsetLeft + td.offsetWidth - grid.clientWidth;
}
function save() { store.set(KEY, JSON.stringify(edits)); }
function put(r, c, v) {
  const before = data[r][c];
  data[r][c] = v;
  if (v === original[r][c]) delete edits[r + ',' + c]; else edits[r + ',' + c] = v;
  // A value typed into a filtered column stays in view until the filter is changed.
  if (filters.has(c) && filters.get(c).has(before)) filters.get(c).add(v);
  paint(r, c); save();
}
function change(r, c, v) { if (v === data[r][c]) return; undo.push([r, c, data[r][c]]); put(r, c, v); undoBtn.disabled = false; }
function undoLast() { const u = undo.pop(); if (!u) return; put(...u); refresh(); if (view.includes(u[0])) select(u[0], u[1]); }

function edit(start) {
  const { r, c } = pick; if (editing || !view.includes(r)) return;
  const td = cellAt(r, c), input = el('input'); input.value = start ?? data[r][c]; input.setAttribute('aria-label', `${head[c]}, row ${r + 2}`);
  td.textContent = ''; td.classList.add('editing'); td.append(input); editing = { finish };
  input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  function finish(keep) {
    if (!editing) return; editing = null; td.classList.remove('editing');
    const v = input.value; if (keep) change(r, c, v); paint(r, c); select(pick.r, pick.c, false);
  }
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', e => {
    e.stopPropagation(); if (e.isComposing) return;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault(); finish(e.key !== 'Escape'); grid.focus({ preventScroll: true });
      if (e.key === 'Enter') move(e.shiftKey ? -1 : 1, 0); if (e.key === 'Tab') move(0, e.shiftKey ? -1 : 1);
    }
  });
}
function move(dr, dc) {
  if (!view.length) return;
  const at = Math.max(0, view.indexOf(pick.r));
  select(view[Math.min(view.length - 1, Math.max(0, at + dr))], Math.min(head.length - 1, Math.max(0, pick.c + dc)));
}
tbody.addEventListener('click', e => {
  const td = e.target.closest('td'); if (!td || e.target.tagName === 'INPUT') return;
  const r = +td.dataset.r, c = +td.dataset.c, again = r === pick.r && c === pick.c && matchMedia('(pointer: coarse)').matches && document.activeElement === grid;
  select(r, c, false); grid.focus({ preventScroll: true }); if (again) edit();
});
tbody.addEventListener('dblclick', e => { if (e.target.closest('td') && e.target.tagName !== 'INPUT') edit(); });
grid.addEventListener('keydown', e => {
  if (e.target !== grid) return;
  const ctrl = e.ctrlKey || e.metaKey, steps = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-14, 0], PageDown: [14, 0] };
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); undoLast(); }
  else if (ctrl && e.key.toLowerCase() === 'c' && !String(getSelection())) { navigator.clipboard?.writeText(data[pick.r][pick.c]).catch(() => {}); }
  else if (ctrl || e.altKey) return;
  else if (steps[e.key]) { e.preventDefault(); e.stopPropagation(); move(...steps[e.key]); }
  else if (e.key === 'Home') { e.preventDefault(); move(0, -99); }
  else if (e.key === 'End') { e.preventDefault(); move(0, 99); }
  else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); edit(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (view.includes(pick.r)) { change(pick.r, pick.c, ''); select(pick.r, pick.c); } }
  else if (e.key.length === 1) { e.preventDefault(); e.stopPropagation(); edit(e.key); }
});

function openMenu(c) {
  const again = menu?.c === c; closeMenu(); if (again) return;
  const box = el('div', 'sheet-menu'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Sort or filter ' + head[c]);
  const sorter = (text, dir) => { const b = button('sort', text, () => { sort = { c, dir }; closeMenu(true); refresh(true); }); box.append(b); return b; };
  const first = sorter('Sort A to Z', 1); sorter('Sort Z to A', -1);
  if (sort?.c === c) box.append(button('sort', 'Back to original order', () => { sort = null; closeMenu(true); refresh(true); }));
  // Values that the other filters leave, with how many rows have each.
  const tally = new Map(); for (const r of data) if (passes(r, c)) tally.set(r[c], (tally.get(r[c]) || 0) + 1);
  const values = [...tally.keys()].sort((a, b) => compare(a, b, 1)), was = filters.get(c);
  const checked = new Set(values.filter(v => !was || was.has(v)));
  let shown = values, search = el('input'), before = null;
  search.type = 'search'; search.placeholder = 'Search values'; search.setAttribute('aria-label', 'Search values in ' + head[c]);
  const list = el('div', 'sheet-values'), ok = button('sheet-btn go', 'Apply', apply);
  const draw = () => {
    list.replaceChildren(...shown.map(v => {
      const l = el('label'), i = el('input'); i.type = 'checkbox'; i.checked = checked.has(v);
      i.addEventListener('change', () => { i.checked ? checked.add(v) : checked.delete(v); ok.disabled = !checked.size; });
      l.append(i, el('span', '', v || '(blank)'), el('small', '', tally.get(v))); return l;
    }));
    ok.disabled = !checked.size;
  };
  const only = vs => { checked.clear(); vs.forEach(v => checked.add(v)); };
  // Searching ticks just the matches, so "search, Apply" shows those rows.
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase(); before ??= [...checked];
    shown = q ? values.filter(v => (v || '(blank)').toLowerCase().includes(q)) : values;
    only(q ? shown : before); if (!q) before = null; draw();
  });
  const links = el('div', 'sheet-links');
  links.append(button('', 'Select all', () => { shown.forEach(v => checked.add(v)); draw(); }), button('', 'Clear', () => { shown.forEach(v => checked.delete(v)); draw(); }));
  const foot = el('div', 'sheet-foot'); foot.append(button('sheet-btn', 'Cancel', () => closeMenu(true)), ok);
  function apply() {
    if (!checked.size) return;
    if (checked.size === values.length) filters.delete(c); else filters.set(c, new Set(checked));
    closeMenu(true); refresh(true);
  }
  box.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
    else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); apply(); }
  });
  box.append(search, links, list, foot); draw(); document.body.append(box);
  menu = { c, box }; place(); first.focus({ preventScroll: true });
}
function place() {
  const { c, box } = menu, at = colBtns[c].getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8)) + 'px';
  box.style.top = Math.max(8, Math.min(at.bottom + 2, innerHeight - box.offsetHeight - 8)) + 'px';
}
function closeMenu(refocus) { if (!menu) return; const { c, box } = menu; menu = null; box.remove(); if (refocus) colBtns[c].focus({ preventScroll: true }); }
document.addEventListener('pointerdown', e => { if (menu && !menu.box.contains(e.target) && !e.target.closest?.('.sheet-col')) closeMenu(); });
addEventListener('scroll', e => { if (menu && !menu.box.contains(e.target)) place(); }, true);
addEventListener('resize', () => { if (menu) place(); });

function expand(on) {
  root.classList.toggle('big', on); bigBtn.textContent = on ? 'Shrink' : 'Expand'; document.documentElement.style.overflow = on ? 'hidden' : '';
  if (!on) root.scrollIntoView({ block: 'nearest' });
}
root.addEventListener('keydown', e => { if (e.key === 'Escape' && root.classList.contains('big')) expand(false); });
refresh();

// Questions: what the student types is kept in this browser. Submit shows the answer and why.
for (const box of document.querySelectorAll('.sheet-qs textarea')) {
  const key = 'art-sheet.answer.' + box.id, item = box.closest('li');
  const submit = item.querySelector('button'), answer = item.querySelector('.sheet-answer');
  const ready = () => { submit.disabled = !box.value.trim(); };
  const reveal = () => { answer.hidden = false; submit.hidden = true; };
  box.value = store.get(key) || '';
  ready(); if (store.get(key + '.submitted')) reveal();
  box.addEventListener('input', () => { store.set(key, box.value); ready(); });
  submit.addEventListener('click', () => { store.set(key + '.submitted', '1'); reveal(); answer.focus({ preventScroll: true }); });
}
