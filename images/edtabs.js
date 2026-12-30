// The Sandbox editor: tabs, an optional second pane beside the first, and a history of
// the last five runs.
//
// It hands sandbox.js one object shaped exactly like a single cmeditor.js handle (`value`,
// `selectionStart`/`End`, `setSelectionRange`, `focus`, `addEventListener('input')`,
// `setError`, `clearError`, `flashRange`) that always means *the pane you last worked in*.
// Everything that already talked to "the editor" -- Run, ctrl+enter, the diagram's
// click-to-build, Download .sql -- therefore works on the focused tab with no change.
//
// Each pane has its own tabs and one CodeMirror editor; switching tabs swaps the text in
// that editor rather than keeping an editor per tab. Cheaper, and the only cost is that
// undo history does not survive a tab switch.
import { createEditor } from './cmeditor.js';
import { splitStatements } from './sqlsplit.js';

// History keeps every statement run, newest first, up to HISTORY_MAX -- enough to go back
// through a session, small enough that localStorage never fills. The list shows about
// five at a time and scrolls for the rest. A very long statement is kept to HISTORY_CHARS.
const HISTORY_MAX = 200;
const HISTORY_CHARS = 5000;

export const ICON_DOWNLOAD = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">'
  + '<path d="M8 1.5v8m0 0L4.75 6.25M8 9.5l3.25-3.25M2.5 12.5h11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
export const ICON_EDIT = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">'
  + '<path d="M10.8 2.7l2.5 2.5-7.6 7.6-3.1.6.6-3.1 7.6-7.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';

/**
 * Turn a name into a text box in place. Enter or leaving the box keeps the new name,
 * Escape keeps the old one; an empty name counts as Escape.
 * @param el      the element showing the name (hidden while editing)
 * @param value   the current name
 * @param save    called with the new name, only when it changed
 */
export function inlineEdit(el, value, save) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'inedit';
  input.value = value;
  input.maxLength = 40;
  input.setAttribute('aria-label', 'Name');
  input.size = Math.max(6, Math.min(24, value.length + 2));
  el.hidden = true;
  el.after(input);
  input.focus();
  input.select();
  let done = false;
  const finish = keep => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    input.remove();
    el.hidden = false;
    if (keep && v && v !== value) save(v);
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    e.stopPropagation();               // keep Alt+arrows and the like off the page
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('pointerdown', e => e.stopPropagation());
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * @param o.panesEl   where the panes go
 * @param o.histEl    the history list's host (the <aside>)
 * @param o.state     saved state from serialize(), or null
 * @param o.initial   text for the first tab when there is no saved state
 * @param o.onRun     ctrl/cmd+enter in any pane
 * @param o.onChange  called after anything worth saving changed
 */
export function createTabbedEditor(o) {
  const panes = [];                 // { el, strip, box, ed, run, tabs: [{name, text}], active }
  // One Run button per pane, all driven by one state, because there is one database: while
  // any pane runs, every Run is disabled, and only the pane that is running says so.
  const runState = { disabled: true, text: 'Starting Postgres…', busy: 'true', runner: null };
  const applyRun = () => panes.forEach(p => {
    p.run.disabled = runState.disabled;
    p.run.setAttribute('aria-busy', runState.busy);
    p.run.textContent = runState.text === 'Running…' && runState.runner !== p ? 'Run ▸' : runState.text;
  });
  let focus = 0;
  let history = [];                 // { sql, ok, at } newest first
  let tabCount = 0;                 // numbers "Query N", never reused within a visit
  const inputFns = [];
  const changed = () => { if (o.onChange) o.onChange(); };
  const emit = () => { for (const fn of inputFns) { try { fn(); } catch (e) { /* keep going */ } } };

  const cur = () => panes[Math.min(focus, panes.length - 1)];
  const nextName = () => `Query ${++tabCount}`;

  function addPane(tabs, active) {
    const el = document.createElement('div');
    el.className = 'edpane';
    const strip = document.createElement('div');
    strip.className = 'edtabs';
    strip.setAttribute('role', 'tablist');
    const box = document.createElement('div');
    box.className = 'sqlbox';
    const pane = { el, strip, box, tabs, active: Math.min(active || 0, tabs.length - 1), ed: null };
    pane.ed = createEditor({
      doc: tabs[pane.active].text,
      ariaLabel: 'SQL editor',
      maxHeightEm: 34,
      onRun: () => { focus = panes.indexOf(pane); o.onRun && o.onRun(); },
    });
    pane.ed.addEventListener('input', () => {
      pane.tabs[pane.active].text = pane.ed.value;
      if (panes.indexOf(pane) === focus) emit();
      changed();
    });
    box.append(pane.ed.el);
    // Download floats over the top right of the editor, see-through until you reach for it,
    // so it never covers code for long and is nowhere near a tab's close button.
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'eddl';
    dl.innerHTML = ICON_DOWNLOAD;
    dl.title = 'Download this tab as a .sql file';
    dl.setAttribute('aria-label', 'Download this tab as a .sql file');
    dl.addEventListener('click', () => downloadTab(pane, pane.active));
    box.append(dl);
    const row = document.createElement('div');
    row.className = 'runrow';
    pane.run = document.createElement('button');
    pane.run.type = 'button';
    pane.run.className = 'run';
    pane.run.addEventListener('click', () => { setFocus(panes.indexOf(pane)); o.onRun && o.onRun(); });
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = 'ctrl+enter runs · select lines to run only those';
    row.append(pane.run, hint);
    el.append(strip, box, row);
    // The pane you last touched is the one Run, the diagram and Download act on.
    el.addEventListener('focusin', () => setFocus(panes.indexOf(pane)));
    el.addEventListener('pointerdown', () => setFocus(panes.indexOf(pane)));
    panes.push(pane);
    o.panesEl.append(el);
    layout();
    applyRun();
    return pane;
  }

  function setFocus(i) {
    if (i < 0 || i === focus) return;
    focus = i;
    layout();
    emit();          // "the editor" now has different text: download state, builder etc.
    changed();
  }

  function layout() {
    o.panesEl.dataset.n = String(panes.length);
    panes.forEach((p, i) => { p.el.classList.toggle('edfocus', panes.length > 1 && i === focus); renderTabs(p); });
  }

  function renderTabs(p) {
    const pi = panes.indexOf(p);
    p.strip.innerHTML = p.tabs.map((t, i) => {
      const on = i === p.active;
      return `<span class="edtab${on ? ' on' : ''}" data-i="${i}" draggable="true">`
        + `<button type="button" role="tab" aria-selected="${on}" class="edtab-name" data-act="open" data-i="${i}" title="${esc(t.name)} (double-click to rename, drag or Alt+arrow keys to reorder)">${esc(t.name)}</button>`
        + `<button type="button" class="edtab-ren" data-act="rename" data-i="${i}" aria-label="Rename ${esc(t.name)}" title="Rename tab">${ICON_EDIT}</button>`
        + `<button type="button" class="edtab-x" data-act="close" data-i="${i}" aria-label="Close ${esc(t.name)}" title="Close tab">×</button></span>`;
    }).join('') + `<button type="button" class="edtab-add" data-act="add" aria-label="New tab in pane ${pi + 1}" title="New tab">+</button>`;
  }

  function show(p, i) {
    p.tabs[p.active].text = p.ed.value;
    p.active = i;
    p.ed.value = p.tabs[i].text;          // fires the pane's input listener, which is fine
    renderTabs(p);
    p.ed.focus();
  }

  function openTab(p, name, text) {
    p.tabs[p.active].text = p.ed.value;
    p.tabs.push({ name, text });
    show(p, p.tabs.length - 1);
    setFocus(panes.indexOf(p));
    changed();
  }

  function closeTab(p, i) {
    p.tabs[p.active].text = p.ed.value;
    p.tabs.splice(i, 1);
    if (!p.tabs.length) {
      // The last tab of the second pane closes the split; of the only pane, it leaves a
      // fresh empty tab -- there is always somewhere to type.
      if (panes.length > 1) { removePane(p); changed(); return; }
      p.tabs.push({ name: nextName(), text: '' });
    }
    if (p.active >= p.tabs.length || i < p.active) p.active = Math.max(0, p.active - (i < p.active ? 1 : 0));
    p.active = Math.min(p.active, p.tabs.length - 1);
    p.ed.value = p.tabs[p.active].text;
    renderTabs(p);
    changed();
  }

  function removePane(p) {
    const i = panes.indexOf(p);
    p.ed.destroy && p.ed.destroy();
    p.el.remove();
    panes.splice(i, 1);
    focus = Math.min(focus, panes.length - 1);
    layout();
    emit();
  }

  o.panesEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const p = panes.find(x => x.strip.contains(b));
    if (!p) return;
    const i = Number(b.dataset.i);
    if (b.dataset.act === 'open' && i !== p.active) { show(p, i); changed(); }
    else if (b.dataset.act === 'close') closeTab(p, i);
    else if (b.dataset.act === 'add') openTab(p, nextName(), '');
    else if (b.dataset.act === 'rename') renameTab(p, i);
    else if (b.dataset.act === 'download') downloadTab(p, i);
  });
  // Reorder: drag a tab along its own strip, or Alt+Left/Right on its name.
  function moveTab(p, i, j) {
    if (j < 0 || j >= p.tabs.length || j === i) return;
    p.tabs[p.active].text = p.ed.value;
    const keep = p.tabs[p.active];
    p.tabs.splice(j, 0, ...p.tabs.splice(i, 1));
    p.active = p.tabs.indexOf(keep);
    renderTabs(p);
    changed();
  }
  let dragTab = null;
  const dropMark = () => o.panesEl.querySelectorAll('.edtab.dropb, .edtab.dropa').forEach(t => t.classList.remove('dropb', 'dropa'));
  // Before or after the tab under the pointer, by which half it is over.
  const dropAt = (e, t) => { const r = t.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };
  o.panesEl.addEventListener('dragstart', e => {
    const t = e.target.closest && e.target.closest('.edtab');
    const p = t && panes.find(x => x.strip.contains(t));
    if (!p) return;
    dragTab = { p, i: Number(t.dataset.i), t };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', p.tabs[dragTab.i].name);
    t.classList.add('moving');
  });
  o.panesEl.addEventListener('dragover', e => {
    const t = dragTab && e.target.closest('.edtab');
    if (!t || !dragTab.p.strip.contains(t)) return;
    e.preventDefault();
    dropMark();
    t.classList.add(dropAt(e, t) ? 'dropa' : 'dropb');
  });
  o.panesEl.addEventListener('drop', e => {
    const t = dragTab && e.target.closest('.edtab');
    if (!t || !dragTab.p.strip.contains(t)) return;
    e.preventDefault();
    const { p, i } = dragTab;
    let j = Number(t.dataset.i) + (dropAt(e, t) ? 1 : 0);
    if (j > i) j--;
    moveTab(p, i, j);
  });
  o.panesEl.addEventListener('dragend', () => { if (dragTab) dragTab.t.classList.remove('moving'); dragTab = null; dropMark(); });
  o.panesEl.addEventListener('keydown', e => {
    const b = e.target.closest('.edtab-name');
    if (!b || !e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const p = panes.find(x => x.strip.contains(b));
    const i = Number(b.dataset.i), j = i + (e.key === 'ArrowLeft' ? -1 : 1);
    if (!p || j < 0 || j >= p.tabs.length) return;
    e.preventDefault();
    moveTab(p, i, j);
    p.strip.querySelector(`.edtab-name[data-i="${j}"]`).focus();
  });
  o.panesEl.addEventListener('dblclick', e => {
    const b = e.target.closest('.edtab-name');
    const p = b && panes.find(x => x.strip.contains(b));
    if (p) renameTab(p, Number(b.dataset.i));
  });

  // localStorage is per-browser; this is the deliberate way off the machine: the tab's own
  // SQL, named after the tab.
  function downloadTab(p, i) {
    if (i === p.active) p.tabs[i].text = p.ed.value;
    const t = p.tabs[i];
    if (!t.text.trim()) { o.notify && o.notify(`Nothing to download: ${t.name} is empty.`, true); return; }
    const name = (t.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'query') + '.sql';
    const url = URL.createObjectURL(new Blob([t.text], { type: 'application/sql' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    // A turn later: revoking in the same tick as the click races the download in some
    // browsers and yields an empty file.
    setTimeout(() => URL.revokeObjectURL(url), 0);
    o.notify && o.notify(`Downloaded ${name}.`);
  }

  function renameTab(p, i) {
    const nameBtn = p.strip.querySelector(`.edtab-name[data-i="${i}"]`);
    if (!nameBtn) return;
    inlineEdit(nameBtn, p.tabs[i].name, v => { p.tabs[i].name = v; renderTabs(p); changed(); });
  }
  // Middle-click closes a tab, as in every browser.
  o.panesEl.addEventListener('auxclick', e => {
    const b = e.target.closest('.edtab-name');
    if (!b || e.button !== 1) return;
    const p = panes.find(x => x.strip.contains(b));
    if (p) closeTab(p, Number(b.dataset.i));
  });

  // ---- history ------------------------------------------------------------
  function renderHistory() {
    if (!o.histEl) return;
    const list = o.histEl.querySelector('.edhist-list');
    list.innerHTML = history.length ? history.map((h, i) => {
      const line = h.sql.replace(/\s+/g, ' ').trim();
      return `<li><button type="button" data-h="${i}" title="${esc(h.sql)}">`
        + `<span class="edhist-mark ${h.ok ? 'ok' : 'bad'}" aria-label="${h.ok ? 'ran' : 'failed'}">${h.ok ? '✓' : '✗'}</span>`
        + `<span class="edhist-sql">${esc(line)}</span></button></li>`;
    }).join('') : '<li class="edhist-empty">Runs appear here.</li>';
  }
  if (o.histEl) o.histEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-h]');
    if (!b) return;
    const h = history[Number(b.dataset.h)];
    if (h) openTab(cur(), nextName(), h.sql);
  });

  // ---- restore ------------------------------------------------------------
  const st = o.state && Array.isArray(o.state.panes) && o.state.panes.length ? o.state : null;
  if (st) {
    for (const sp of st.panes.slice(0, 2)) {
      const tabs = (sp.tabs || []).filter(t => t && typeof t.text === 'string')
        .map(t => ({ name: String(t.name || 'Query'), text: t.text }));
      if (tabs.length) addPane(tabs, sp.active | 0);
    }
    history = (st.history || []).filter(h => h && typeof h.sql === 'string').slice(0, HISTORY_MAX);
    tabCount = st.tabCount | 0;
    focus = Math.min(st.focus | 0, panes.length - 1);
  }
  if (!panes.length) addPane([{ name: nextName(), text: o.initial || '' }], 0);
  layout();
  renderHistory();

  // ---- the single-editor surface sandbox.js talks to ----------------------
  return {
    get el() { return o.panesEl; },
    /** Stands in for the one Run button sandbox.js used to have: whatever it sets applies
     *  to every pane's button, and "Running…" shows only on the pane that started the run. */
    runButton: {
      get disabled() { return runState.disabled; },
      set disabled(v) { runState.disabled = !!v; applyRun(); },
      get textContent() { return runState.text; },
      set textContent(v) {
        if (v === 'Running…' && runState.text !== 'Running…') runState.runner = cur();
        runState.text = v;
        applyRun();
      },
      setAttribute(k, v) { if (k === 'aria-busy') { runState.busy = String(v); applyRun(); } },
      addEventListener() { /* each pane's button calls onRun itself */ },
    },
    get value() { return cur().ed.value; },
    set value(v) { const p = cur(); p.ed.value = v; p.tabs[p.active].text = p.ed.value; },
    get selectionStart() { return cur().ed.selectionStart; },
    get selectionEnd() { return cur().ed.selectionEnd; },
    set selectionStart(v) { cur().ed.selectionStart = v; },
    set selectionEnd(v) { cur().ed.selectionEnd = v; },
    setSelectionRange(a, b) { cur().ed.setSelectionRange(a, b); },
    focus() { cur().ed.focus(); },
    addEventListener(type, fn) { if (type === 'input' && typeof fn === 'function') inputFns.push(fn); },
    setError(e) { cur().ed.setError(e); },
    clearError() { cur().ed.clearError(); },
    flashRange(a, b) { cur().ed.flashRange(a, b); },

    /** The focused tab's name, for naming a download. */
    tabName() { const p = cur(); return p.tabs[p.active].name; },
    /** Open a second pane beside the first, or close it if there already is one. */
    toggleSplit() {
      if (panes.length > 1) { removePane(panes[1]); changed(); return false; }
      const p = addPane([{ name: nextName(), text: '' }], 0);
      setFocus(panes.indexOf(p));
      p.ed.focus();
      changed();
      return true;
    },
    isSplit() { return panes.length > 1; },
    /** Each pane's element, in order, so a page can keep something per pane (sandbox results). */
    paneEls() { return panes.map(p => p.el); },
    /** The pane Run last acted on, or that has focus. */
    focusEl() { return cur().el; },
    /** Record a run: one entry per statement, newest first. A failed run marks all of
     *  its statements, because the whole run was rolled back. */
    record(sql, ok) {
      const stmts = splitStatements(sql).map(st => st.trim()).filter(Boolean);
      const add = (stmts.length ? stmts : [sql.trim()]).reverse()
        .map(st => ({ sql: st.slice(0, HISTORY_CHARS), ok: !!ok }));
      history = [...add, ...history].slice(0, HISTORY_MAX);
      renderHistory();
      changed();
    },
    serialize() {
      panes.forEach(p => { p.tabs[p.active].text = p.ed.value; });
      return { panes: panes.map(p => ({ tabs: p.tabs, active: p.active })), focus, history, tabCount };
    },
  };
}
