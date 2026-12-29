// lab.js — the SQL exercises that sit *inside* a module's content.
//
// The older shape (db.js, still used by module 2) was one editor in a sticky
// console beside a block of numbered steps at the foot of the page: read the whole
// module, then do all the SQL at once. This file is the other arrangement — an
// exercise lives in the section that teaches it, with its own editor, and you build
// a little, break a little, and read on. The database is shared across all of them,
// so the page is still one continuous session: exercise 4 breaks the table exercise
// 3 built.
//
// Four rules this file keeps:
//
//   1. The SQL is authored once, in the <pre class="codeblock"> of each .tryit. The
//      editor is seeded from it. Nothing on the page is a second copy of a query.
//   2. The markup as authored is complete without JavaScript: highlighted SQL,
//      Copy button, and every outcome callout on screen. Everything this file adds
//      is an enhancement, and it only ever adds it on a layout that is about to
//      have a real database in it (≥881px — below that the editor is unusable
//      without a keyboard and booting would spend ~16 MB of a phone's data on a
//      database nobody can reach).
//   3. It never throws into the page. A dead CDN leaves a readable module.
//   4. One database, one worker, however many editors.
//
// The engine — loading PGlite, starting the worker, rendering a result set — is
// pgengine.js, shared with the Sandbox and with db.js.
import { boot, esc, renderCards, capOwnSchemas } from './pgengine.js';
import { syncSchema, clearSchema, addSchemaHost } from './schema.js';
import { createEditor } from './cmeditor.js';
import { saveLessonResult } from './lesson-grade.js';
import { methodCheck, runCredit, sameResults, sameShape } from './quizgrade.js';

// The graded questions (body data-questions), keyed by id, for their method rules.
let questionsByIdPromise = null;
function gradedQuestions() {
  const file = document.body.dataset.questions;
  if (!file) return Promise.resolve({});
  return questionsByIdPromise ||= import('./' + file)
    .then(m => Object.fromEntries(m.QUESTIONS.map(q => [q.id, q])))
    .catch(() => ({}));
}

const blocks = [...document.querySelectorAll('.tryit')];
const SLUG = document.body.dataset.slug || 'lesson';
const KEYED = 'answerKey' in document.body.dataset;
// <body data-admin-key>: the admin switch alone, for a lesson whose student view stays as it is.
const ADMIN_KEY = KEYED || 'adminKey' in document.body.dataset;
const wide = matchMedia('(min-width: 881px)');
// Optional sample schemas, seeded once per boot. Existing labs still start empty.
const datasets = [...new Set(blocks.map(b => b.dataset.dataset).filter(Boolean))];
const sampleFiles = { museum: 'data/museum.sql', hudsonu: 'data/hudsonu.sql', intake: 'data/intake.sql', intake_start: 'data/intake-start.sql' };

// localStorage throws in private mode on read *as well as* write — the site's
// standing rule — so every access is guarded and fails silently. A lab that refuses
// to open because it could not save is worse than one that forgets.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nothing to do */ } },
};

// Which exercises this browser has already got right. One key for the page, not one
// per exercise: it changes at most once per run, so there is nothing to debounce and
// no reason to spend nine keys on it. JSON.parse is inside the try on purpose — a
// hand-mangled value must fail the same silent way a blocked read does.
const DONE_KEY = 'is302.lab.' + SLUG + '.done';
// Set by the admin Reset page, so the reload's pagehide flush cannot write the boxes back.
let resetting = false;
const doneSet = (() => {
  try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]')); }
  catch (e) { return new Set(); }
})();
const saveDone = () => store.set(DONE_KEY, JSON.stringify([...doneSet]));

let db, worker, busy = null;      // busy holds the .tryit currently running, or null
let ready = false;                // the database is up and its sample data loaded
let booted = false;               // declared here, not beside bootOnce(): init() runs
                                  // at the top of this module and would otherwise read
                                  // it from the temporal dead zone.

if (blocks.length) init();

function init() {
  blocks.forEach((el, i) => mount(el, i + 1));
  // Gate the outcome callouts here rather than in the markup. This is the whole
  // progressive-enhancement story: the page as authored shows every callout, and
  // only a page that can actually run the experiment takes them away. No JS, a
  // failed import, a phone — each reads exactly as the page reads with this file
  // deleted. Applied synchronously (a deferred module, so before DOMContentLoaded),
  // and deliberately never re-applied on resize: a window that grows past 880px
  // mid-read must not make paragraphs vanish under the reader.
  if (wide.matches && blocks.some(b => b.dataset.expect)) {
    document.body.classList.add('lab-gated');
    blocks.forEach(b => { if (doneSet.has(b.dataset.ex)) markDone(b); });
    // Belt and braces on the one failure that would otherwise be silent and total.
    // bootOnce() has its own catch, but anything thrown *before* that try — a typo
    // in this file, a bad import — would leave the page gated with no way to earn
    // an outcome: every callout hidden, permanently, and no error the reader can
    // see. The gate is a promise that running the experiment is possible; if this
    // file cannot keep it, the gate comes off. (This is not hypothetical: a
    // temporal-dead-zone reference to `booted` did exactly that during development.)
    try { bootOnce(); } catch (e) {
      document.body.classList.remove('lab-gated');
      console.warn('Lab unavailable — showing every outcome.', e);
    }
  }
  wide.addEventListener('change', e => { if (e.matches) bootOnce(); });
}

// ---------------------------------------------------------------------------
// One exercise.
//
// The controls are built here rather than written into the page nine times: the
// authored markup is a heading, a prose line, the SQL, and the outcome — the four
// things that are actually about *this* exercise. Everything identical between them
// is this function's business, which also means the control set can change in one
// place instead of nine.
function mount(el, n) {
  // Saved SQL and done marks key on the exercise's id where it has one: a position shifts
  // when an exercise is removed, and every box after it would load its neighbor's SQL.
  el.dataset.ex = el.id || String(n);
  const pre = el.querySelector('.codeblock');
  if (!pre) return;
  // textContent, not innerText: canvas-gate.js keeps the lesson visibility:hidden while it
  // checks access, and innerText of hidden text is "" -- every editor seeded empty.
  const sql = pre.textContent.trim();

  // The editor. It replaces the highlighted block rather than sitting beside it —
  // two copies of the same six lines, one of them dead, is what this arrangement is
  // trying to get away from. theme.css hides .codewrap below 881px in exchange, so
  // a phone keeps the highlighted, copyable version and loses only the box it could
  // not have typed into.
  const box = document.createElement('div');
  box.className = 'sqlbox';
  // Restore what the student left here, and fall back to the authored SQL. Unlike
  // the old single console this box is never empty: it *is* the exercise, so an
  // empty one would be a lesson with its content removed.
  const KEY = 'is302.lab.' + SLUG + (el.id ? '.' + el.id : '.ex' + n);
  const saved = store.get(KEY);
  // A graded lesson (<body data-answer-key>) starts a student's walkthrough box empty: the
  // SQL is behind the Hint button below, and the admin view fills it in (syncKey).
  const hideSql = KEYED && el.id.startsWith('q');
  // A saved copy of the authored SQL is not the student's work (an earlier admin view saved
  // one into every box), so a hidden-SQL box starts empty rather than showing it.
  const own = saved && saved.trim() && !(hideSql && saved.trim() === sql) ? saved : '';
  const initial = own || (hideSql ? '' : sql);
  // CodeMirror, through cmeditor.js — which presents the textarea surface this file was
  // written against (`value`, `focus`, `addEventListener('input')`), so everything below
  // is unchanged. ctrl+enter moves into the editor's own keymap: a keydown listener on
  // the old textarea never sees those keys once CodeMirror owns the editing surface.
  const ta = createEditor({
    doc: initial,
    ariaLabel: 'SQL editor — exercise ' + n,
    maxHeightEm: 26,
    onRun: () => execute(el)
  });
  box.append(ta.el);

  let t = 0;
  ta.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(flush, 400);
  });
  // The debounce would lose the last few hundred ms of typing to a reload or a tab
  // close; these two shut that window. pagehide, not unload — unload is unreliable
  // on mobile and blocks the back/forward cache.
  // The admin view's SQL is shown, never saved: it is not anyone's work.
  const flush = () => { if (!resetting && !(el._lab && el._lab.keyView)) store.set(KEY, ta.value); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  const row = document.createElement('div');
  row.className = 'runrow';

  const run = document.createElement('button');
  run.type = 'button';
  run.className = 'run';
  run.disabled = true;
  run.setAttribute('aria-busy', 'true');   // starting is temporarily unavailable, not forbidden
  run.textContent = 'Starting Postgres…';

  // Reset is the same act as Stop — terminating the worker is the only way to end a
  // running query, and it necessarily takes the database with it — so it is one
  // button that changes its name. It resets the *shared* database, which is worth
  // saying plainly on a page where nine exercises depend on each other.
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'chip';
  reset.disabled = true;
  reset.title = datasets.length
    ? 'Restores the sample data for every exercise on this page. Your SQL stays put.'
    : 'Empties the database for every exercise on this page and starts over. Your SQL stays put.';
  reset.textContent = 'Reset ⟲';

  const revert = document.createElement('button');
  revert.type = 'button';
  revert.className = 'chip revert';
  revert.title = 'Put the original SQL for this exercise back in the box.';
  revert.textContent = 'Restore SQL';
  revert.addEventListener('click', () => {
    ta.value = sql;
    flush();
    ta.focus();
  });

  const schemaBtn = document.createElement('button');
  schemaBtn.type = 'button';
  schemaBtn.className = 'chip';
  schemaBtn.title = 'Show the tables that exist right now.';
  schemaBtn.textContent = 'Schema';
  // The diagram is otherwise drawn only after a run, so asking before one read an empty cache
  // and said "No tables yet" over a loaded database. Read the catalog on the click instead.
  schemaBtn.addEventListener('click', () => {
    // A second press on the same exercise closes the diagram.
    if (panel && panel.parentElement === el && panel.open) { panel.open = false; return; }
    showSchema(el, true);
    const mine = db;
    if (ready) syncSchema(mine, () => db === mine);
    else clearSchema('Postgres is starting…');
  });

  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = 'ctrl+enter also runs';

  row.append(run, reset, revert, schemaBtn, hint);

  // Announcement and payload are separate. .result is display:none until a run
  // finishes, so a live region on it fires unreliably, and a whole <table> injected
  // into a polite region is read as one flat run-on utterance. The table renders
  // unannounced; a one-line summary goes to this always-present status line.
  const note = document.createElement('p');
  note.className = 'sr-only';
  note.setAttribute('role', 'status');

  const res = document.createElement('div');
  res.className = 'result';

  // Before the callout, so the outcome stays the last thing in the exercise.
  const callout = el.querySelector('.callout');
  const anchor = callout || el.querySelector('.solution') || null;
  for (const node of [box, row, note, res]) el.insertBefore(node, anchor);

  // What the admin view puts in the box: the walkthrough SQL, or a practice question's solution.
  const solution = el.dataset.check && el.querySelector('#' + el.dataset.check);
  const keySql = !ADMIN_KEY ? '' : hideSql ? sql : solution && solution !== pre ? solution.textContent.trim() : '';
  el._lab = { ta, run, reset, res, note, sql, n, hideSql, keySql };
  if (hideSql) {
    // The hint: shows the hidden SQL (with its Copy button) and offers to put it in the box.
    const hintBtn = document.createElement('button');
    hintBtn.type = 'button';
    hintBtn.className = 'chip hintbtn';
    hintBtn.title = 'Show the SQL for this step.';
    hintBtn.textContent = '\u{1F4A1} Hint';
    hintBtn.setAttribute('aria-expanded', 'false');
    hintBtn.addEventListener('click', () => {
      hintBtn.setAttribute('aria-expanded', String(el.classList.toggle('hint-open')));
    });
    (el.querySelector('.helper') || el.querySelector('.question') || el.querySelector('h3'))?.after(hintBtn);
    const wrap = pre.closest('.codewrap');
    const copy = wrap && wrap.querySelector('.copy-btn');
    if (copy) {
      const tools = document.createElement('div');
      tools.className = 'codetools';
      const insert = document.createElement('button');
      insert.type = 'button';
      insert.className = 'copy-btn insert-btn';
      insert.textContent = 'Insert';
      insert.addEventListener('click', () => { ta.value = sql; flush(); ta.focus(); });
      copy.replaceWith(tools);
      tools.append(insert, copy);
    }
  }
  run.addEventListener('click', () => execute(el));
  reset.addEventListener('click', () => resetDb(el));
  // No keydown listener here any more — ctrl+enter is the editor's own keymap, wired
  // through onRun above. See cmeditor.js.
}

// ---------------------------------------------------------------------------
// The schema panel.
//
// One panel, not nine. It is the same live diagram the Sandbox draws — schema.js
// owns #schema and caches the node, so moving the node between exercises keeps that
// reference (and its ResizeObserver) valid. Moving it is the point: the schema you
// want is the schema of the thing you just ran, underneath the thing you just ran.
// It opens by itself when a run actually moved the schema, and the Schema chip on
// every exercise summons it the rest of the time.
let panel = null;
function schemaPanel() {
  if (panel) return panel;
  panel = document.createElement('details');
  panel.className = 'schemabox';
  const sum = document.createElement('summary');
  sum.textContent = 'Your schema';
  const hostEl = document.createElement('div');
  hostEl.className = 'schema';
  hostEl.id = 'schema';               // schema.js mounts on this id
  hostEl.setAttribute('role', 'group');
  hostEl.setAttribute('aria-label', 'Schema diagram — updates after every run');
  panel.append(sum, hostEl);
  return panel;
}
function showSchema(el, open) {
  const p = schemaPanel();
  if (p.parentElement !== el) el.append(p);   // follow the reader to this exercise
  // Draw only this exercise's dataset: both samples share one database, and a diagram of
  // museum and hudsonu together is two unrelated schemas on one canvas.
  addSchemaHost(p.querySelector('#schema'), el.dataset.dataset || null);
  if (open) p.open = true;
}

// ---------------------------------------------------------------------------
function setBusy(el, on) {
  const { run, reset } = el._lab;
  busy = on ? el : null;
  run.disabled = on;
  run.setAttribute('aria-busy', String(on));
  run.textContent = on ? 'Running…' : 'Run ▸';
  reset.textContent = on ? 'Stop ■' : 'Reset ⟲';
  // Every other exercise is unavailable while one is mid-flight: they share a
  // database, and two runs against one worker is a race the student would read as
  // the page being broken.
  for (const other of blocks) {
    if (other === el || !other._lab) continue;
    other._lab.run.disabled = on;
    other._lab.run.setAttribute('aria-busy', String(on));
  }
}

function show(el, html, announce) {
  const { res, note } = el._lab;
  res.className = 'result show';
  res.innerHTML = html;
  note.textContent = announce || '';
}

// Every statement's result, not just the last: an exercise that is a DROP, a CREATE
// and an INSERT has three things to report, and "OK — 2 rows affected" was only ever
// the third of them.
const renderRun = (out, ms, sql) => renderCards(out, ms, sql);   // pgengine.js

/**
 * Did the run match what the exercise declared?
 * data-expect is either "ok" (this should run clean) or a substring of the Postgres
 * message it is supposed to earn — "violates foreign key constraint" rather than a
 * bare "error", because *which* refusal happened is the whole lesson. A substring
 * rather than the full message means a Postgres release that rewords the detail line
 * does not silently break the lab.
 * @returns true / false, or null when there is nothing to check.
 */
function matched(el, err) {
  const want = (el.dataset.expect || '').trim();
  if (!want) return null;
  if (want === 'ok') return !err;
  if (!err) return false;
  return err.toLowerCase().includes(want.toLowerCase());
}

// The exercise explaining itself. Every order-dependency on this page surfaces as
// one of two Postgres messages — the table it needs is not there, or the table it
// builds already is — so those get the sentence that actually helps and the rest say
// plainly which way the run went wrong. The Postgres error is still printed above
// this in full; this is the lesson's voice under it, not a replacement for it.
function mismatchNote(el, err) {
  const n = el._lab.n;
  const want = (el.dataset.expect || '').trim();
  if (err && /does not exist/i.test(err))
    return `This exercise builds on the ones above it, and the table it needs is not in this database yet. Work down from the first exercise — each one leaves the database the next expects.`;
  if (err && /already exists/i.test(err))
    return `Exercise ${n} has already been run against this database, so what it creates is still there. Press Reset ⟲ for an empty database and start from the top.`;
  if (!err)
    return `Exercise ${n} was supposed to be refused, and this run went through. If you edited the SQL, press Restore SQL.`;
  if (want === 'ok')
    return `Exercise ${n} was expected to run clean. If you edited the SQL, press Restore SQL.`;
  return `Exercise ${n} expected a different refusal — one mentioning "${want}". If you edited the SQL, press Restore SQL.`;
}

function markDone(el) {
  if (el.classList.contains('ex-done')) return;
  el.classList.add('ex-done');          // reveals this exercise's callout — see theme.css
  const h = el.querySelector('h3');
  if (h && !h.querySelector('.sdone')) {
    const tag = document.createElement('span');
    tag.className = 'sdone';
    tag.textContent = 'done ✓';
    h.append(tag);
  }
  doneSet.add(el.dataset.ex);
  saveDone();
}

async function execute(el) {
  const { ta } = el._lab;
  const sql = ta.value.trim();
  if (!sql || !db || busy) return;
  setBusy(el, true);
  const mine = db;                                  // Reset swaps db out from under us
  const t0 = performance.now();
  try {
    let html, announce, err = null;
    let resultMatches = true, method = null;
    try {
      // search_path belongs to the shared session: choose it on every run.
      if (el.dataset.dataset) await db.exec(`set search_path to "${el.dataset.dataset}", public`);
      // rowMode 'array': two unaliased columns can share a name (sum, sum), and object
      // rows keep only the last of them, so a correct answer would show and check wrong.
      const out = await db.exec(sql, { rowMode: 'array' });   // one result per statement
      if (el.dataset.check) {
        const answer = document.getElementById(el.dataset.check);
        if (!answer) throw new Error('Exercise solution is missing.');
        const expected = await db.exec(answer.textContent, { rowMode: 'array' });
        // Compare column positions and the full row multiset, retaining duplicates.
        // Aliases and display order are not requirements for these exercises.
        const signature = results => JSON.stringify(results.map(r => ({
          columns: r.fields.length,
          rows: r.rows.map(row => JSON.stringify(row)).sort()
        })));
        resultMatches = signature(out) === signature(expected);
        // A graded question that names its method (quizgrade.js) earns partial credit; the
        // grade server repeats this check before anything counts.
        const q = (await gradedQuestions())[el.id];
        if (q && q.methods) {
          const m = methodCheck(sql, q.methods);
          const starter = q.starter && !resultMatches
            ? await db.exec(q.starter, { rowMode: 'array' }).catch(() => null) : null;
          const credit = runCredit({ match: resultMatches, methodOk: m.ok,
            sameAsStarter: Boolean(starter && sameResults(starter, out)), shape: sameShape(expected, out) });
          method = { credit, message: m.message };
        }
      }
      el._lab.ta.clearError();                      // a clean run drops the last squiggle
      ({ html, announce } = renderRun(out, performance.now() - t0, sql));
    } catch (e) {
      err = e && e.message ? e.message : String(e);
      // Postgres reports a 1-based character offset for most syntax errors. Handing it
      // to the editor marks the character itself, which beats printing the message and
      // leaving the student to count — the module 4 trap ("invalid input syntax for
      // type json", pointing at a where-clause literal) is exactly the case where the
      // message alone does not say where to look.
      el._lab.ta.setError({ message: err, position: e && e.position });
      // db.exec() wraps the whole script in one implicit transaction, so a failure
      // in statement 3 also rolls back statements 1–2. Students reliably assume the
      // earlier ones "went through"; say otherwise before they go looking. Splitting
      // every build from the break that follows it is what keeps this note rare on
      // this page — an exercise that creates a table no longer also destroys it.
      // The `--` strip is deliberate: several exercises end their last statement
      // with a trailing comment, and a bare /;\s*\S/ reads that comment as a second
      // statement and reports a one-statement run as a rolled-back script.
      const tx = /;\s*\S/.test(sql.replace(/--[^\n]*/g, ''))
        ? '<p class="dbnote">Everything you ran is one transaction — because this failed, none of the statements were applied.</p>'
        : '';
      html = `<p class="dberr">${esc(err)}</p>${tx}`;
      announce = 'Error: ' + err.split('\n')[0];
    }
    let ok = matched(el, err) === true && !resultMatches ? false : matched(el, err);
    if (method && !err && method.credit < 1) {
      ok = null;                                    // not done; say what it earned instead
      const pct = Math.round(method.credit * 100) + '% credit';
      const note = resultMatches ? `Right result, but ${method.message}. ${pct} so far.`
        : method.credit ? `Not the target result yet. ${pct} for using the asked-for method; keep going.`
        : method.message ? `Not the target result yet, and ${method.message}.`
        : 'Not the target result yet.';
      html += `<p class="dbnote">${esc(note)}</p>`;
      announce += ' ' + note;
      // Only a run that beats this page's best goes to the grade server.
      if (method.credit > (el._lab.best || 0)) { el._lab.best = method.credit; void saveLessonResult(el, sql, false); }
    }
    if (ok === true) {
      markDone(el);
      announce += ' This exercise checks out.';
      // Keep the lesson responsive while the server independently checks and saves.
      void saveLessonResult(el, sql);
    } else if (ok === false) {
      // An answer-key page hides solutions from students, so only point to one that is showing.
      const sol = el.querySelector('details.solution');
      const note = !err && !resultMatches
        ? 'The query ran, but its columns or rows differ from the target. Check the prompt and try again'
          + (sol && getComputedStyle(sol).display !== 'none' ? '; the solution is available below.' : '.')
        : mismatchNote(el, err);
      html += `<p class="dbnote">${esc(note)}</p>`;
      announce += ' ' + note;
    }
    if (db === mine) show(el, html, announce);
  } finally {
    if (db === mine) setBusy(el, false);
  }
  // Not awaited, and deliberately after the button is released: the diagram is a
  // read-through of the catalog, so a slow or never-settling introspection (Stop
  // terminated the worker mid-flight) must not be able to strand the Run button.
  // The panel moves to this exercise either way; it only *opens* itself when the
  // schema actually changed, so a SELECT never shoves a diagram under the reader.
  showSchema(el, false);
  syncSchema(mine, () => db === mine).then(moved => { if (moved && db === mine) showSchema(el, true); });
}

async function resetDb(el) {
  const wasBusy = !!busy;
  for (const b of blocks) if (b._lab) { b._lab.run.disabled = true; b._lab.reset.disabled = true; }
  el._lab.reset.setAttribute('aria-busy', 'true');
  el._lab.reset.textContent = 'Restarting…';
  db = null;
  worker.terminate();
  clearSchema('Rebuilding the database…');   // gone as of this line -- say so immediately
  try {
    await start();
    const msg = `${wasBusy ? 'Query stopped. ' : ''}${datasets.length ? 'Sample data restored.' : 'Fresh, empty database — every exercise on this page starts over.'} Your SQL is untouched.`;
    show(el, `<p class="dbok">${msg}</p>`, msg);
    const mine = db;
    syncSchema(mine, () => db === mine);      // new database: the diagram must go empty
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    show(el, `<p class="dberr">Could not restart Postgres: ${esc(msg)}</p>`, 'Error: ' + msg);
  }
  setBusy(el, false);
  for (const b of blocks) if (b._lab) { b._lab.reset.disabled = false; b._lab.reset.setAttribute('aria-busy', 'false'); }
  el._lab.reset.textContent = 'Reset ⟲';
}

async function start() {
  ready = false;
  ({ db, worker } = await boot());
  for (const id of datasets) {
    if (!sampleFiles[id]) throw new Error('Unknown lab dataset: ' + id);
    const response = await fetch(sampleFiles[id]);
    if (!response.ok) throw new Error('Could not load ' + id + ' sample data.');
    await db.exec(`create schema "${id}"; set search_path to "${id}"`);
    await db.exec(await response.text());
  }
  await db.exec('set search_path to public');
  // Seed first so the sample schemas belong to the baseline, leaving three schemas
  // for the student, just as in the Sandbox. Unseeded labs still start in public.
  await capOwnSchemas(db, 3);
  ready = true;
  // Someone opened the diagram while this was loading: draw what is there now.
  if (panel && panel.isConnected) { const mine = db; syncSchema(mine, () => db === mine); }
}

async function bootOnce() {
  if (booted) return;
  booted = true;
  try {
    await start();
    for (const b of blocks) {
      if (!b._lab) continue;
      b._lab.run.disabled = false;
      b._lab.run.setAttribute('aria-busy', 'false');
      b._lab.run.textContent = 'Run ▸';
      b._lab.reset.disabled = false;
      b._lab.reset.setAttribute('aria-busy', 'false');
    }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    for (const b of blocks) {
      if (!b._lab) continue;
      b._lab.run.textContent = 'Postgres unavailable';
      b._lab.run.setAttribute('aria-busy', 'false');   // forbidden now, not merely busy
      b._lab.reset.setAttribute('aria-busy', 'false');
    }
    // No database means no way to earn an outcome, so every outcome goes back on
    // screen. The gate is only ever worth having when running the exercise is
    // possible.
    document.body.classList.remove('lab-gated');
    if (blocks[0]) show(blocks[0], `<p class="dberr">Could not start Postgres: ${esc(msg)}</p>`, 'Error: ' + msg);
  }
}

// ---------------------------------------------------------------------------
// The answer-key switch, as on the exam pages: on a graded lesson (<body data-answer-key>)
// students see no SQL -- walkthrough SQL is behind each Hint, practice solutions not at all --
// and an admin of this lesson's quiz (nav.js isAdmin(quiz)) gets a switch to the admin view.
// Not remembered: every visit starts in the student view until the switch is checked.
// Sign-in can settle before or after this module runs, so it syncs now and on every change.
if (ADMIN_KEY) {
  const quizId = document.body.dataset.lti;
  const keyPanel = document.createElement('div');
  keyPanel.className = 'card sub keypanel';
  keyPanel.hidden = true;
  keyPanel.innerHTML = '<b>Admin</b><label class="keytoggle"><input type="checkbox" class="keybox"> Answer key</label>';
  const box = keyPanel.querySelector('.keybox');
  // Reset page: forget everything this browser saved for the lesson (each box's SQL and the
  // done marks that reveal the result callouts), then reload to a fresh start.
  const resetPage = document.createElement('button');
  resetPage.type = 'button';
  resetPage.className = 'chip';
  resetPage.textContent = 'Reset page';
  resetPage.title = 'Clear your SQL and results on this page and start over.';
  resetPage.addEventListener('click', () => {
    resetting = true;
    try {
      const prefix = 'is302.lab.' + SLUG + '.';
      Object.keys(localStorage).filter(k => k.startsWith(prefix)).forEach(k => localStorage.removeItem(k));
    } catch (e) { /* private mode: nothing was saved */ }
    location.reload();
  });
  keyPanel.append(resetPage);
  document.querySelector('main.lesson h1')?.closest('div')?.after(keyPanel);
  const syncKey = () => {
    const admin = Boolean(window.is302 && window.is302.isAdmin && window.is302.isAdmin(quizId));
    keyPanel.hidden = !admin;
    const on = admin && box.checked;
    document.body.classList.toggle('answer-key', on);
    document.querySelectorAll('details.solution').forEach(d => { d.open = on; });
    // The admin view: every box holds its answer -- walkthrough SQL, or the practice solution.
    // Unchecked, the boxes go back to what was there before.
    blocks.forEach(b => {
      const lab = b._lab;
      if (!lab || !lab.keySql || Boolean(lab.keyView) === on) return;
      if (on) { lab.own = lab.ta.value; lab.keyView = true; lab.ta.value = lab.keySql; }
      else { lab.ta.value = lab.own || ''; lab.keyView = false; }
    });
  };
  box.addEventListener('change', syncKey);
  document.addEventListener('auth:changed', syncKey);
  document.addEventListener('admin:changed', syncKey);
  syncKey();
}
