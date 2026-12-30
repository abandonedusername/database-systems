// The full-page Sandbox (sandbox.html). Same engine as the lesson's "Try it" pane
// — pgengine.js boots PGlite in a Web Worker, schema.js draws the live diagram —
// but wired for open-ended work instead of a scripted lab:
//
//   · the database arrives seeded, because a blank database is a dead end for a
//     student with nothing to type (see DATASETS / data/*.sql);
//   · every statement's result is shown, not just the last one, so a script's
//     DDL/DML feedback isn't swallowed by its final SELECT;
//   · the editor's text is persisted to localStorage, because losing your work to
//     a page reload is unacceptable in a scratch space (the *database* is not
//     persisted — see "Why the database is not persisted" below);
//   · ctrl/cmd+enter runs, and runs only the selection if there is one.
//
// ---------------------------------------------------------------------------
// Workspaces
//
// The page holds up to MAX_REGIONS workspaces, each a schema pane, an editor and a
// results pane stamped from the <template> in sandbox.html. They share one Postgres.
// That is not a saving, it is the design: a student builds a table in one workspace
// and queries it from the next, and every schema pane shows the same database. It is
// also the only affordable shape — a second PGlite instance costs ~690 MB of WASM
// heap (measured), so five independent databases would take a laptop out.
//
// Because the database is one and single-threaded, Run is gated globally: while any
// workspace is running, every Run is disabled and the header's Reset reads "Stop".
// ---------------------------------------------------------------------------
import { boot, esc, renderResult, capOwnSchemas } from './pgengine.js';
import { splitStatements, describe } from './sqlsplit.js';
import { createTabbedEditor, inlineEdit, ICON_EDIT } from './edtabs.js';
import { syncSchema, clearSchema, flashSchema, resetLayout, getPlaced, putPlaced,
         addSchemaHost, removeSchemaHost, setHostSchema } from './schema.js';
import { createBuilder, pick, resetBuilder, ownsText } from './querybuilder.js';

// ---------------------------------------------------------------------------
// Why the database is not persisted
//
// PGlite can persist to IndexedDB, and it was considered and rejected:
//   1. Its IndexedDB filesystem loads every file into memory at start, so a
//      student who once built a large table pays that cost on every visit — and
//      can wedge themselves past the ~1.5–2 GB in-memory ceiling into a page that
//      no longer boots, with no in-page way out.
//   2. Stop and Reset are necessarily the same control (terminating the worker is
//      the only way to cancel a query in v0.5.4), so the one recovery button a
//      stuck student has would also destroy their "permanent" database. A database
//      whose only escape hatch wipes it isn't a persistent database.
//   3. Persistence needs a stable dataDir name, which puts two tabs back on one
//      store — the exact cross-tab sharing the per-tab PGliteWorker id exists to
//      prevent. A per-tab dataDir instead leaks a new database per visit, forever.
// What a student actually loses on reload is their SQL, and that *is* persisted.
// The data is a fixed rebuild from the chosen data/*.sql, so a reload costs a boot, not
// a body of work.
// ---------------------------------------------------------------------------

const MAX_REGIONS = 5;
// Schemas of the student's own, on top of whatever the chosen dataset ships. How that
// is enforced -- and why it is Postgres that enforces it -- is capOwnSchemas() in
// pgengine.js, which the lesson pages call with the same number.
const MAX_OWN_SCHEMAS = 3;
const LEGACY_SQL_KEY = 'is302.sandbox.sql';     // from when there was one editor
const REGIONS_KEY = 'is302.sandbox.regions';
const sqlKey = id => 'is302.sandbox.sql.' + id;
const tabsKey = id => 'is302.sandbox.tabs.' + id;     // tabs, split and history (edtabs.js)
const histKey = id => 'is302.sandbox.histopen.' + id;
const questionKey = id => 'is302.sandbox.question.' + id;  // the box beside "Editor"
const nameKey = id => 'is302.sandbox.name.' + id;       // a workspace's own name, if given
const nsKey = id => 'is302.sandbox.schema.' + id;
// A workspace saved to the student's account (auth.js workspaces): which saved one it is,
// and its change log, kept here so a reload can rebuild its tables (replayLog).
const linkKey = id => 'is302.sandbox.saved.' + id;
const logKey = id => 'is302.sandbox.changes.' + id;

// Display cap. Higher than the lesson's 200 because the results here get the full
// page width and their own scroll container, so more rows are actually readable.
// Display only — the query always runs in full.
const MAX_ROWS = 500;
// How much of one result is loaded into the page. Rows are cheap and cells are what cost
// memory, so the limit is cells: 2,000,000 is ~200,000 rows of 10 columns, a few seconds
// and ~100 MB [measured 2026-09-29: 144k x 10 took 3.4 s / 73 MB; 5.76M x 10 took 113 s
// and 2.4 GB, which is a crashed Chromebook]. Under it nothing changes; over it the rest
// is never fetched, and the result says so.
const MAX_CELLS = 2000000;
const CAP_HINT = ` Add <code>OFFSET ${MAX_ROWS}</code> to see the next page.`;
// Result-card icons, drawn in currentColor so they follow the theme.
const ICON_COPY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">'
  + '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>'
  + '<path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const ICON_DL = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">'
  + '<path d="M8 1.5v8m0 0L4.75 6.25M8 9.5l3.25-3.25M2.5 12.5h11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

// ---------------------------------------------------------------------------
// The sample databases live in data/*.sql, not in this file, and are fetched only
// when chosen. Hudson University is ~2.3 MB of real rows from the textbook's own
// database; inlining that would make every visit pay for a dataset most students
// never open. Keeping them as .sql also means nothing in the data -- a backtick or
// a ${ in a product name -- can break a JS template literal.
//
// hudsonu is the STORE/SALES database, mirrored row-for-row from the `hudsonu` schema
// of the course Supabase project, which students also reach over postgres_fdw. The two
// have to agree, so data/hudsonu.sql is not edited by hand -- see
// IS302/hudson-sales-archive-vs-supabase.md.
const DATASETS = [
  ['trucks',  'Food trucks',       '8 trucks, 32 items, 60 students, 2,400 sales'],
  ['museum',  'Museum',            '57 museums, 421 artists, 4,294 works'],
  ['hudsonu', 'Hudson University', '7,042 customers, 8,326 sales, 1,598 products'],
  ['f1',      'Formula 1',         '917 drivers, 1,172 races, 27,599 results'],
  // One table on purpose. It is here for the recursive association -- the foreign key
  // from a table back to itself -- which none of the other four has.
  ['raft',    'RAFT 2 employees',  '4 employees, each supervised by another'],
];
// Each one is loaded into a schema of its own, named for it -- `trucks.truck`,
// `raft.employee` -- inside the single Postgres this page runs. That is what makes the
// choice a workspace's own rather than the page's: five workspaces can sit in five
// different sample databases at once, because a schema is a segment of one database and
// a second database is not affordable (a PGlite instance is ~690 MB of WASM heap).
const DATASET_IDS = DATASETS.map(d => d[0]);
const DEFAULT_SCHEMA = 'trucks';
const DS_KEY = 'is302.sandbox.dataset';         // the last schema a new workspace opens in
const sqlCache = new Map();

// ---------------------------------------------------------------------------
// The public databases, on top of the five above.
//
// Same mechanism exactly -- data/<id>.sql, one schema named for it, built the first time
// a workspace looks at it. What is different is that a student chooses them, so they are
// listed in data/catalog.json rather than here, and there is a limit on how many can be
// loaded at once: each is a real Postgres schema inside a WASM heap that does not grow,
// and the largest of them is 38 MB of INSERTs.
//
// MAX_ADDED is its own limit and does NOT touch MAX_OWN_SCHEMAS above. An added database
// is passed to capOwnSchemas as part of the baseline, so loading two of them still leaves
// a student all three of the schemas they may create themselves.
const MAX_ADDED = 2;
const ADDED_KEY = 'is302.sandbox.added';
const CATALOG_URL = 'sandbox-catalog.json';

// Fetched once, lazily, and the page works without it: the five course databases are
// listed above and need nothing from the network. A catalog that will not load costs the
// Add dialog and nothing else.
let catalog = [];
let catalogErr = null;
let catalogJob = null;
function loadCatalog() {
  if (!catalogJob) {
    catalogJob = fetch(CATALOG_URL)
      .then(r => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); })
      .then(j => { catalog = Array.isArray(j.public) ? j.public : []; })
      .catch(e => { catalogErr = e && e.message ? e.message : String(e); });
  }
  return catalogJob;
}

function readAdded() {
  try {
    const v = JSON.parse(store.get(ADDED_KEY) || 'null');
    if (Array.isArray(v)) return v.filter(x => typeof x === 'string').slice(0, MAX_ADDED);
  } catch (e) { /* fall through */ }
  return [];
}
let added = [];                  // set properly at boot, once `store` exists

/** Every schema this page builds, as against every schema the student made. */
const isDataset = id => DATASET_IDS.includes(id) || added.includes(id);
const baselineNames = () => ['public', ...DATASET_IDS, ...added];

// Which sample databases have actually been built. Seeding is lazy: booting all five
// would make every visit pay for the four nobody opened.
const seeded = new Set();
const seeding = new Map();      // id -> the in-flight promise, so two workspaces asking
                                // at once do not both run the script

const qi = n => '"' + String(n).replace(/"/g, '""') + '"';

// Loads and runs take turns on the one connection. A run started while a sample database
// was still loading used to put both in one transaction, and its failure undid the load.
// Keyed by database, so a turn lost when Stop kills the worker cannot block the next one.
const turns = new WeakMap();     // database -> when its last load or run ends
async function takeTurn(on) {
  const before = turns.get(on);
  let done;
  turns.set(on, new Promise(r => { done = r; }));
  await before;
  return done;
}

async function ensureDataset(id) {
  if (!isDataset(id) || seeded.has(id)) return;
  if (seeding.has(id)) return seeding.get(id);
  const mine = db;
  const job = (async () => {
    const sql = await datasetSql(id);
    if (db !== mine) return;                    // Reset swapped the database out
    const done = await takeTurn(mine);
    try {
      if (db !== mine) return;
      await db.exec(`CREATE SCHEMA IF NOT EXISTS ${qi(id)}`);
      // The scripts create their tables unqualified, so where they land is search_path's
      // to decide. Set it in its own exec first; every run sets its own afterwards.
      await db.exec(`SET search_path TO ${qi(id)}`);
      await db.exec(sql);
      seeded.add(id);
    } finally { done(); }
  })();
  seeding.set(id, job);
  try { await job; } finally { seeding.delete(id); }
}

async function datasetSql(id) {
  if (!sqlCache.has(id)) {
    const r = await fetch(`sandbox-data-${id}.sql`);
    if (!r.ok) throw new Error(`Could not load the ${id} sample data (${r.status}).`);
    sqlCache.set(id, await r.text());
  }
  return sqlCache.get(id);
}

// localStorage can be unavailable (private mode, storage disabled, quota), and a
// sandbox that refuses to open because it couldn't save is worse than one that
// forgets. Every access is guarded and failure is silent.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* nothing to do */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* nothing to do */ } },
};

// Needs `store`, which is why it is here rather than beside the rest of the catalog code.
added = readAdded();
const saveAdded = () => store.set(ADDED_KEY, JSON.stringify(added));

// The editor starts empty. A canned query invites running rather than writing, and it
// is the student's scratch space, not ours. The saved value is dropped when it is the
// retired starter coming back: the page wrote it into the editor on an earlier visit
// and the autosave persisted it, so it would otherwise reappear for every student who
// visited before it was removed.
const STARTER_SIG = '-- Sandbox: a real Postgres, running in this tab.';

let db, worker, busy = false;
let activeRegion = null;               // the workspace last touched, for the TA snapshot
const regions = [];                    // live, in page order

// ---------------------------------------------------------------------------
// One workspace.
//
// Everything a workspace owns is found under its own root element, never by id:
// there are up to five of each of these on the page.
// ---- toasts ----------------------------------------------------------------
// One line, bottom of the screen, gone after a few seconds. Every copy and download says
// what it did -- and, for a result that was cut off, that it did not take everything.
let toastBox = null;
function toast(msg, bad = false) {
  if (!toastBox) {
    toastBox = document.createElement('div');
    toastBox.className = 'toasts';
    toastBox.setAttribute('role', 'status');
    toastBox.setAttribute('aria-live', 'polite');
    document.body.append(toastBox);
  }
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, bad || msg.length > 80 ? 6000 : 3500);
}
const exported = (verb, n, r) => r && r.truncated
  ? `${verb} the first ${n.toLocaleString()} rows only. The rest were not loaded.`
  : `${verb} ${n.toLocaleString()} row${n === 1 ? '' : 's'}.`;

// ---- running with a size limit ---------------------------------------------
// db.exec() would hand the page every row of every result, and an unfiltered cross join
// is millions of them. So each statement that returns rows is read through a cursor, a
// cell budget at a time, and the cursor is abandoned once MAX_CELLS is reached -- the rest
// is never computed into the page. Everything else runs as before.
//
// It keeps the old all-or-nothing behaviour by running the script inside one BEGIN ...
// COMMIT. A script that manages its own transactions (BEGIN, COMMIT, SAVEPOINT...) or
// uses a command that cannot run inside one (VACUUM, CREATE DATABASE...), or a session
// already in a transaction the student opened, runs the old way, uncapped: the student is
// in charge of the transaction there, and wrapping it would change what their SQL means.
const TX_CONTROL = /^(BEGIN|START\s+TRANSACTION|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE|PREPARE\s+TRANSACTION|VACUUM|CREATE\s+DATABASE|DROP\s+DATABASE|ALTER\s+SYSTEM|CREATE\s+INDEX\s+CONCURRENTLY|REINDEX\b[^;]*CONCURRENTLY|DISCARD|CHECKPOINT)\b/i;
const ROWISH = /^(SELECT|WITH|VALUES|TABLE)\b/i;
const lead = st => st.replace(/^(\s|--[^\n]*|\/\*[\s\S]*?\*\/)+/, '');

async function runCapped(db, sql) {
  const stmts = splitStatements(sql);
  if (!stmts.length || stmts.some(st => TX_CONTROL.test(lead(st)))) return db.exec(sql);
  // Already inside a transaction the student opened in an earlier run? SAVEPOINT only
  // works inside one, so it is the test.
  let open = false;
  try { await db.exec('SAVEPOINT _is302_probe'); open = true; await db.exec('RELEASE SAVEPOINT _is302_probe'); } catch (e) { /* not in one */ }
  if (open) return db.exec(sql);

  const out = [];
  await db.exec('BEGIN');
  try {
    for (const st of stmts) {
      if (!ROWISH.test(lead(st))) { out.push(...await db.exec(st)); continue; }
      // SELECT ... INTO and data-modifying WITHs cannot be cursors; those run directly.
      await db.exec('SAVEPOINT _is302_q');
      try { await db.exec(`DECLARE _is302_c NO SCROLL CURSOR FOR ${st}`); }
      catch (e) { await db.exec('ROLLBACK TO SAVEPOINT _is302_q'); out.push(...await db.exec(st)); continue; }
      const first = await db.query('FETCH 1000 FROM _is302_c');
      const cap = Math.max(1000, Math.floor(MAX_CELLS / Math.max(1, first.fields.length)));
      let rows = first.rows;
      if (rows.length === 1000) rows = rows.concat((await db.query(`FETCH ${cap - 1000} FROM _is302_c`)).rows);
      const more = rows.length >= cap && (await db.query('FETCH 1 FROM _is302_c')).rows.length > 0;
      await db.exec('CLOSE _is302_c; RELEASE SAVEPOINT _is302_q');
      out.push({ rows, fields: first.fields, affectedRows: 0, truncated: more });
    }
    await db.exec('COMMIT');
  } catch (e) {
    try { await db.exec('ROLLBACK'); } catch (e2) { /* nothing more to undo */ }
    throw e;
  }
  return out;
}

// ---- saved workspaces: the change log --------------------------------------
// The database is rebuilt from data/*.sql on every load, so a saved workspace carries its
// edits as the runs that made them: every successful run that changed something, with the
// schema it ran in. Opening one rebuilds those schemas from their sample data and runs the
// log again.
const READONLY = /^(SELECT|TABLE|VALUES|EXPLAIN|SHOW)\b/i;
function changes(sql) {
  return splitStatements(sql).map(st => lead(st).trim()).filter(Boolean).some(st =>
    /^SELECT\b[\s\S]*\bINTO\b/i.test(st) ||
    (/^WITH\b/i.test(st) ? /\b(INSERT|UPDATE|DELETE|MERGE)\b/i.test(st) : !READONLY.test(st)));
}
async function replayLog(entries) {
  let failed = 0;
  for (const e of entries) {
    try {
      if (isDataset(e.schema)) await ensureDataset(e.schema);
      await db.exec(e.schema === 'public' ? 'SET search_path TO public'
                                          : `SET search_path TO ${qi(e.schema)}, public`);
      await db.exec(e.sql);
    } catch (err) {
      failed++;
      // A failure inside the student's own BEGIN leaves the session aborted.
      try { await db.query('SELECT 1'); } catch (e2) { try { await db.exec('ROLLBACK'); } catch (e3) { /* next one says */ } }
    }
  }
  return failed;
}
// A sample database back to exactly its data/<id>.sql.
async function freshDataset(id) {
  await ensureDataset(id);
  await db.exec(`DROP SCHEMA ${qi(id)} CASCADE`);
  seeded.delete(id);
  await ensureDataset(id);
}

// ---- the schema diagram as a picture ---------------------------------------
// The SVG is styled by theme.css, which a serialized copy would lose, so every element's
// computed look is written onto a clone first. Drawn at 2x so it stays sharp in a slide.
const SVG_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity',
  'font-family', 'font-size', 'font-weight', 'letter-spacing', 'text-anchor', 'dominant-baseline'];
async function diagramPng(svg) {
  const clone = svg.cloneNode(true);
  const src = [svg, ...svg.querySelectorAll('*')], dst = [clone, ...clone.querySelectorAll('*')];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    dst[i].setAttribute('style', SVG_PROPS.map(k => `${k}:${cs.getPropertyValue(k)}`).join(';'));
  });
  const [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
  clone.setAttribute('width', w);
  clone.setAttribute('height', h);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const k = 2, c = document.createElement('canvas');
    c.width = w * k; c.height = h * k;
    const g = c.getContext('2d');
    g.fillStyle = getComputedStyle(svg.closest('.panel') || document.body).backgroundColor || '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.scale(k, k);
    g.drawImage(img, 0, 0, w, h);
    return await new Promise(ok => c.toBlob(ok, 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

function createRegion(id) {
  const tpl = document.getElementById('regiontpl');
  const root = tpl.content.firstElementChild.cloneNode(true);
  root.dataset.rid = id;
  const q = sel => root.querySelector(sel);

  const schemaHost = q('.schema');
  const nspick = q('.nspick');
  const res = q('.result');
  const status = q('.resnote');
  let runbtn;                    // set once the editor exists: one Run per pane (edtabs.js)

  // Tabs, a second pane on demand, and the last five runs. `ta` behaves as one editor --
  // whichever pane was last used -- so everything below is unchanged by it. edtabs.js.
  const edwrap = q('.edwrap');
  let tabsState = null;
  try { tabsState = JSON.parse(store.get(tabsKey(id)) || 'null'); } catch (e) { /* start fresh */ }
  const legacy = store.get(sqlKey(id)) ?? (id === 'r1' ? store.get(LEGACY_SQL_KEY) : null);
  let saveTimer = 0, resReady = false;   // onChange can fire before layoutResults exists
  const ta = createTabbedEditor({
    panesEl: q('.edpanes'),
    histEl: q('.edhist'),
    state: tabsState,
    initial: legacy && legacy.trim() && !legacy.startsWith(STARTER_SIG) ? legacy : '',
    onRun: () => run(),
    notify: (msg, bad) => toast(msg, bad),     // each tab has its own .sql download
    onChange: () => { if (resReady) layoutResults(); clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); },
  });
  runbtn = ta.runButton;
  const splitbtn = q('.psplit'), histbtn = q('.phist');
  const syncSplit = () => splitbtn.setAttribute('aria-pressed', String(ta.isSplit()));
  syncSplit();
  splitbtn.addEventListener('click', () => { ta.toggleSplit(); syncSplit(); layoutResults(); });
  const edq = q('.edq');
  // This workspace's change log (replayLog). Kept in localStorage only once it is linked
  // to a saved workspace; otherwise it lasts as long as this page's database does.
  let log = [];
  try { if (store.get(linkKey(id))) log = JSON.parse(store.get(logKey(id)) || '[]') || []; } catch (e) { log = []; }
  const persistLog = () => { if (store.get(linkKey(id))) store.set(logKey(id), JSON.stringify(log)); };
  const addChange = (schema, sql) => { log.push({ schema, sql }); persistLog(); };
  edq.value = store.get(questionKey(id)) || '';
  edq.addEventListener('input', () => store.set(questionKey(id), edq.value));
  // History starts collapsed; opening it is the student's choice, remembered per workspace.
  const histOpen = store.get(histKey(id)) === '1';
  edwrap.classList.toggle('hist-closed', !histOpen);
  histbtn.setAttribute('aria-pressed', String(histOpen));
  histbtn.addEventListener('click', () => {
    const open = edwrap.classList.toggle('hist-closed') === false;
    histbtn.setAttribute('aria-pressed', String(open));
    store.set(histKey(id), open ? '1' : '0');
  });

  // Announcement and payload are separate, as on the lesson page: a whole <table>
  // injected into a polite live region is read as one flat run-on utterance, so the
  // payload renders unannounced and a one-line summary goes to the status line.
  // ---- copy / download one result ---------------------------------------
  // The last run's results, so a card's buttons export the real values rather than
  // scraping the rendered (and possibly row-capped) table.
  // Kept per editor pane, since each pane's results have their own column (layoutResults).
  const lastRun = new Map();
  const cellText = v => v == null ? '' : v instanceof Date
    ? v.toISOString().slice(0, 19).replace('T', ' ').replace(/ 00:00:00$/, '')
    : typeof v === 'object' ? JSON.stringify(v) : String(v);
  function asRows(r) {
    const cols = r.fields.map(f => f.name);
    return [cols, ...r.rows.map(row => cols.map(c => cellText(row[c])))];
  }
  const csvCell = v => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const COPY_TITLE = 'Copy as a table (pastes into Excel or Sheets)';
  res.addEventListener('click', async e => {
    const b = e.target.closest('.ricon');
    if (!b) return;
    const r = (lastRun.get(b.closest('.rslot')) || [])[Number(b.dataset.i)];
    if (!r || !r.fields) return;
    const rows = asRows(r);
    if (b.dataset.act === 'copy') {
      // Tab-separated: a paste into a spreadsheet lands one value per cell.
      const tsv = rows.map(x => x.map(v => v.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
      try {
        await navigator.clipboard.writeText(tsv);
        b.classList.add('done');
        setTimeout(() => b.classList.remove('done'), 1500);
        toast(exported('Copied', rows.length - 1, r));
      } catch (err) {
        toast('Could not copy: the browser blocked the clipboard.', true);
      }
    } else {
      const csv = rows.map(x => x.map(csvCell).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `result-${Number(b.dataset.i) + 1}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);   // a turn later -- see Download .sql
      toast(exported(`Downloaded ${a.download} with`, rows.length - 1, r));
    }
  });

  // ---- rearranging the result cards ------------------------------------
  // Cards sit in rows (.rrow); a row wraps if its cards outgrow the pane. Drag a card by
  // its header and it snaps, live, to wherever the pointer is: beside another card (the
  // half of that card decides before or after), into the empty end of a row, or -- in
  // the gap above, between or below the rows -- into a new row of its own. A row left
  // empty disappears. Alt+Left/Right moves a card along its row, Alt+Up/Down to the row
  // above or below (a new one past the first or last).
  let cardDrag = null;
  const newRow = () => { const r = document.createElement('div'); r.className = 'rrow'; return r; };
  const pruneRows = box => box.querySelectorAll('.rrow').forEach(r => { if (!r.children.length) r.remove(); });

  function placeAt(card, x, y) {
    const box = card.closest('.rcards');
    // Only near the cards: a pointer wandering over the editor is not a drop.
    const bb = box.getBoundingClientRect();
    if (x < bb.left - 40 || x > bb.right + 40 || y < bb.top - 40 || y > bb.bottom + 40) return;
    const rows = [...box.querySelectorAll('.rrow')];
    // Over a row: next to the card under the pointer, or at the row's end.
    for (const row of rows) {
      const r = row.getBoundingClientRect();
      if (y < r.top || y > r.bottom) continue;
      const other = [...row.children].find(c => {
        if (c === card) return false;
        const b = c.getBoundingClientRect();
        return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
      });
      if (other) {
        const b = other.getBoundingClientRect();
        const ref = (x - b.left) / b.width > 0.5 ? other.nextElementSibling : other;
        if (card.parentElement !== row || (ref !== card && ref !== card.nextElementSibling)) row.insertBefore(card, ref);
      } else if (card.parentElement !== row) {
        // Empty space in another row: join it, at the end nearest the pointer.
        const firstLeft = row.firstElementChild ? row.firstElementChild.getBoundingClientRect().left : 0;
        if (x < firstLeft) row.prepend(card); else row.append(card);
      }
      pruneRows(box);
      return;
    }
    // In a gap: a new row there, unless the card is already alone in a row at that spot.
    const before = rows.find(row => y < row.getBoundingClientRect().top);
    const mine = card.parentElement;
    const alone = mine.children.length === 1;
    if (alone && (mine.nextElementSibling === before || (!before && mine === rows[rows.length - 1]))) return;
    const row = newRow();
    box.insertBefore(row, before || null);
    row.append(card);
    pruneRows(box);
  }

  res.addEventListener('pointerdown', e => {
    const h = e.target.closest('.rcard-h');
    if (!h || e.button !== 0 || e.target.closest('button')) return;
    cardDrag = { card: h.parentElement, x0: e.clientX, y0: e.clientY, moved: false, id: e.pointerId };
  });
  res.addEventListener('pointermove', e => {
    const d = cardDrag;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) < 5) return;
      d.moved = true;
      d.card.classList.add('rmoving');
      d.card.closest('.rcards').classList.add('rdragging');   // opens up the gaps to drop in
      try { d.card.querySelector('.rcard-h').setPointerCapture(d.id); } catch (err) { /* fine */ }
    }
    e.preventDefault();
    placeAt(d.card, e.clientX, e.clientY);
  });
  const endCardDrag = () => {
    if (!cardDrag) return;
    cardDrag.card.classList.remove('rmoving');
    const box = cardDrag.card.closest('.rcards');
    if (box) box.classList.remove('rdragging');
    cardDrag = null;
  };
  res.addEventListener('pointerup', endCardDrag);
  res.addEventListener('pointercancel', endCardDrag);
  res.addEventListener('keydown', e => {
    const h = e.target.closest('.rcard-h');
    if (!h || !e.altKey) return;
    const card = h.parentElement, row = card.parentElement, box = row.parentElement;
    if (e.key === 'ArrowLeft') {
      if (card.previousElementSibling) row.insertBefore(card, card.previousElementSibling);
    } else if (e.key === 'ArrowRight') {
      if (card.nextElementSibling) row.insertBefore(card.nextElementSibling, card);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const up = e.key === 'ArrowUp';
      let target = up ? row.previousElementSibling : row.nextElementSibling;
      if (!target && row.children.length === 1) return;          // already alone at the edge
      if (!target) { target = newRow(); up ? box.prepend(target) : box.append(target); }
      target.append(card);
      pruneRows(box);
    } else return;
    e.preventDefault();
    h.focus();
  });

  // ---- column widths ------------------------------------------------------
  // Drag a header's right edge. Capture phase, so the card drag never sees it.
  res.addEventListener('pointerdown', e => {
    const th = e.target.closest('.rbody th');
    if (!th || th.classList.contains('rn') || e.clientX < th.getBoundingClientRect().right - 8) return;
    e.preventDefault();
    e.stopPropagation();
    const table = th.closest('table');
    const ths = [...th.parentElement.cells];
    if (!table.classList.contains('rfixed')) {
      const ws = ths.map(c => c.getBoundingClientRect().width);
      ths.forEach((c, i) => { c.style.width = ws[i] + 'px'; });
      table.style.width = ws.reduce((a, b) => a + b, 0) + 'px';
      table.classList.add('rfixed');
    }
    const x0 = e.clientX, w0 = parseFloat(th.style.width), t0 = parseFloat(table.style.width);
    const move = ev => {
      const w = Math.max(40, w0 + ev.clientX - x0);
      th.style.width = w + 'px';
      table.style.width = t0 + w - w0 + 'px';
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }, true);

  // What the last run did, for the TA snapshot (askta.js): its SQL and results, or its error.
  let lastInfo = null;
  root.addEventListener('focusin', () => { activeRegion = region; });

  // One results column per editor pane: split the editor and the results split with it,
  // each pane's runs landing under it. A slot follows its pane, so closing the first pane
  // keeps the second pane's results.
  const slotOf = new Map();
  function layoutResults() {
    const els = ta.paneEls();
    for (const el of [...slotOf.keys()]) if (!els.includes(el)) { lastRun.delete(slotOf.get(el)); slotOf.delete(el); }
    const slots = els.map(el => {
      if (!slotOf.has(el)) { const d = document.createElement('div'); d.className = 'rslot'; slotOf.set(el, d); }
      return slotOf.get(el);
    });
    res.replaceChildren(...slots);
    res.classList.toggle('rsplit', slots.length > 1);
  }
  const curSlot = () => { layoutResults(); return slotOf.get(ta.focusEl()); };
  resReady = true;
  layoutResults();

  function show(html, announce) {
    res.classList.add('show');
    curSlot().innerHTML = html;
    if (status) status.textContent = announce || '';
  }

  // ---- the editor's text survives a reload --------------------------------
  // Workspace 1 inherits what the single-editor Sandbox saved, so nobody's scratch
  // work disappears the day this page grew workspaces.
  // Every tab, the split and the history are saved as one record. The old single-text
  // key is kept current with the focused tab too, so a rollback of this page loses nothing.
  const save = () => {
    store.set(tabsKey(id), JSON.stringify(ta.serialize()));
    store.set(sqlKey(id), ta.value);
  };

  // ---- which schema this workspace works in -------------------------------
  // The choice that used to be the page's. One database underneath, but each workspace
  // looks at one schema of it: its diagram shows that schema's tables, its clicks build
  // that schema's names, and its runs resolve unqualified names there.
  //
  // search_path is a property of the Postgres session and there is one session, so it
  // cannot be set and left -- the next workspace to run would inherit it. Each run sets
  // its own, which costs one statement. See run().
  let workSchema = store.get(nsKey(id)) || store.get(DS_KEY) || DEFAULT_SCHEMA;
  // Pinned now, not when it is first changed. DS_KEY is only "what a NEW workspace
  // opens in", and without this a workspace that never touched its own picker would
  // read it again on the next load -- and come back in whatever schema some other
  // workspace was switched to in the meantime.
  store.set(nsKey(id), workSchema);

  // Sample databases first, whether or not they have been built yet -- a list that grew
  // as you opened things would be a list you could not navigate. Then public, then
  // whatever the student has made.
  function fillSchemas(nsps) {
    if (!nspick) return;
    const own = nsps.filter(n => n !== 'public' && !isDataset(n));
    nspick.textContent = '';
    const add = (value, label, group) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = label;
      (group || nspick).append(o);
    };
    const gd = document.createElement('optgroup');
    gd.label = 'Sample database';
    for (const [dsid, label] of DATASETS) add(dsid, label, gd);
    nspick.append(gd);
    // Then anything loaded from the catalog, in its own group: a student who added one
    // should be able to tell it from the five the course ships.
    if (added.length) {
      const ga = document.createElement('optgroup');
      ga.label = 'Added';
      for (const id of added) add(id, catalogLabel(id), ga);
      nspick.append(ga);
    }
    const go = document.createElement('optgroup');
    go.label = own.length ? 'Yours' : 'Empty';
    add('public', 'public', go);
    for (const n of own) add(n, n, go);
    nspick.append(go);
    // A schema that has just been dropped cannot stay selected.
    if (!isDataset(workSchema) && !nsps.includes(workSchema)) workSchema = 'public';
    nspick.value = workSchema;
  }

  // Selecting a sample database builds it if this is the first time anyone asked. The
  // page does not pay for the four nobody opens.
  async function useSchema(name) {
    workSchema = name;
    store.set(nsKey(id), name);
    store.set(DS_KEY, name);                    // what the next new workspace opens in
    setHostSchema(schemaHost, name);            // the diagram narrows immediately
    if (isDataset(name) && !seeded.has(name) && db) {
      const was = runbtn.textContent;
      runbtn.textContent = 'Loading sample data…';
      try {
        await ensureDataset(name);
        const mine = db;
        await syncSchema(mine, () => db === mine);
        show(`<p class="dbok">${datasetBlurb(name)}</p>`, datasetBlurb(name));
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        show(`<p class="dberr">Could not load ${esc(name)}: ${esc(msg)}</p>`, 'Error: ' + msg);
      }
      runbtn.textContent = busy ? 'Running…' : was;
    }
  }

  if (nspick) nspick.addEventListener('change', () => useSchema(nspick.value));

  // ---- running ------------------------------------------------------------
  function renderRun(out, ms, sql, tab) {
    const list = Array.isArray(out) ? out : [out];
    // The statements themselves, to say what each command did. Used only when the split
    // lines up one-to-one with Postgres's results; otherwise its own wording stands.
    const stmts = splitStatements(sql || '');
    const said = i => stmts.length === list.length ? describe(stmts[i], list[i] && list[i].affectedRows) : null;
    // Every statement's result, not just the last. A script that ends in a SELECT
    // otherwise silently swallows whether its CREATE and INSERTs did anything.
    // One card per statement, each scrolling on its own, so a long first result never
    // buries the second. Each says how many rows it returned; rows are numbered.
    const done = list.map(r => renderResult(r, MAX_ROWS, CAP_HINT, true));
    // A statement with no result set (CREATE, INSERT...) is just its header line.
    const blocks = done.map(({ html, rows, announce }, i) => {
      // Named for the tab that ran it, so two panes' results cannot be mistaken for each other.
      const title = `<b>${esc(tab ? tab + ' result' : 'Result')}${list.length > 1 ? ' ' + (i + 1) : ''}</b>`;
      const cut = list[i] && list[i].truncated;
      const count = rows == null ? esc(said(i) || announce.replace(/^OK( — )?/, '').replace(/\.$/, '') || 'done')
        : `${rows.toLocaleString()}${cut ? '+' : ''} row${rows === 1 && !cut ? '' : 's'}`;
      const cutNote = cut ? `<p class="dbnote rcut">More than ${rows.toLocaleString()} rows. Only the first ${rows.toLocaleString()} were loaded: the Sandbox stops at ${(MAX_CELLS / 1e6).toLocaleString()} million cells. Add a WHERE or a LIMIT to narrow it.</p>` : '';
      const body = rows == null ? '' : `<div class="rbody">${cutNote}${html}</div>`;
      const tools = rows == null ? '' : `<span class="rtools">`
        + `<button type="button" class="ricon" data-act="copy" data-i="${i}" title="Copy as a table (pastes into Excel or Sheets)" aria-label="Copy the rows of this result">${ICON_COPY}</button>`
        + `<button type="button" class="ricon" data-act="csv" data-i="${i}" title="Download as .csv" aria-label="Download this result as a CSV file">${ICON_DL}</button></span>`;
      return `<section class="rblock${rows == null ? ' rcmd' : ''}"><div class="rcard-h" tabindex="0" title="Drag to move this result, onto another row or into a gap for a new one. Alt+arrow keys move it too.">${title}<span>${count}</span>${tools}</div>${body}</section>`;
    }).join('');
    lastRun.set(curSlot(), list);
    const n = `${list.length} statement${list.length === 1 ? '' : 's'}`;
    show(`<div class="rcards"><div class="rrow">${blocks}</div></div><p class="dbnote">${n} · ${Math.round(ms)} ms</p>`,
      `${n} ran. ${done[done.length - 1].announce}`);
  }

  async function run() {
    // Run the selection if there is one — the affordance every SQL editor has, and
    // the one that makes a long scratch script usable.
    const picked = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
    const sql = (picked || ta.value).trim();
    const tab = ta.tabName();                       // before the await: the student may switch tabs
    const ranIn = workSchema;
    if (!sql || !db || busy) return;
    setBusy(true);
    const mine = db;                                // Stop swaps db out from under us
    await Promise.allSettled([...seeding.values()]);   // a load under way finishes first
    if (db !== mine) return;
    const done = await takeTurn(mine);
    if (db !== mine) return;
    try { await runTurn(mine, sql, tab, ranIn, picked); } finally { done(); }
  }

  async function runTurn(mine, sql, tab, ranIn, picked) {
    // Before the student's script, and as its own exec: prepending it to their SQL
    // would shift every "statement N of M" label by one and put a stray result block
    // above their first one.
    try {
      const qn = '"' + workSchema.replace(/"/g, '""') + '"';
      await db.exec(workSchema === 'public' ? 'SET search_path TO public'
                                            : `SET search_path TO ${qn}, public`);
    } catch (e) {
      // The schema went away between the pick and the run. public still exists.
      workSchema = 'public';
      if (nspick) nspick.value = 'public';
      try { await db.exec('SET search_path TO public'); } catch (e2) { /* the run will say */ }
    }
    const t0 = performance.now();
    try {
      const out = await runCapped(db, sql);         // one result per statement
      if (db === mine) { ta.clearError(); renderRun(out, performance.now() - t0, sql, tab); ta.record(sql, true); lastInfo = { sql, results: out };
        if (changes(sql)) addChange(ranIn, sql); }
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      // Postgres reports a 1-based character offset for most syntax errors; handing it to
      // the editor marks the character rather than leaving the student to count. The
      // offset is into the text that ran, which for a selection is the selection — so
      // only mark when the whole document ran, or the squiggle lands in the wrong place.
      if (db === mine && !picked) ta.setError({ message: msg, position: e && e.position });
      if (db === mine) { ta.record(sql, false); lastInfo = { sql, error: msg }; }
      // db.exec() wraps the whole script in one implicit transaction, so a failure
      // in statement 5 also rolls back statements 1–4. Students reliably assume the
      // earlier ones "went through"; say otherwise before they go looking.
      let note = /;\s*\S/.test(sql)
        ? `<p class="dbnote">Everything you ran is one transaction — because this failed, none of the statements were applied.</p>`
        : '';
      // An error inside an explicit BEGIN leaves the session in a failed transaction, and
      // every later run -- in every workspace -- then fails with "current transaction is
      // aborted" until someone types ROLLBACK, which students do not know to do. Reset was
      // the only way out, and it wipes the data. So: probe, and if the session is stuck,
      // roll it back here and say so.
      if (db === mine) {
        let stuck = false;
        try { await db.query('SELECT 1'); } catch (e2) { stuck = /transaction is aborted/i.test(String(e2 && e2.message)); }
        if (stuck) {
          try { await db.exec('ROLLBACK'); } catch (e3) { /* the next run will say */ }
          addChange(ranIn, 'ROLLBACK');            // so a replay ends that BEGIN the same way
          note = `<p class="dbnote">Your transaction (from BEGIN) failed, so it was rolled back: nothing since BEGIN was kept, and you can keep working.</p>`;
        }
      }
      if (db === mine) show(`<p class="dberr">${esc(msg)}</p>${note}`, 'Error: ' + msg.split('\n')[0]);
    } finally {
      if (db === mine) setBusy(false);
    }
    // Not awaited, and deliberately after the button is released: a never-settling
    // introspection (Stop terminated the worker mid-flight) must not strand Run.
    syncSchema(mine, () => db === mine);
  }

  // ---- click the diagram, build the query ---------------------------------
  // The diagram announces a pick; querybuilder.js owns what a pick means. Both halves
  // flash: the thing that was clicked, and the text that appeared because of it. Without
  // the second one a student who clicks a column in a 20-line statement has no idea what
  // changed, and without the first they cannot tell a missed click from a no-op.
  const builder = createBuilder();
  let liveFks = [];

  // The builder only owns the text while the text is still exactly what it emitted. The
  // moment a student edits by hand, their statement is theirs -- the next click starts a
  // fresh one rather than silently discarding what they wrote.
  ta.addEventListener('input', () => { if (!ownsText(builder, ta.value)) resetBuilder(builder); });

  // This workspace's pane only. Clicking a column in workspace 2 builds workspace 2's
  // query, which is the whole point of having more than one.
  schemaHost.addEventListener('schema:pick', async (e) => {
    const { table, column } = e.detail;
    if (!db) return;
    try {
      // Ask for the foreign keys at click time rather than caching them: the student may
      // have just run a CREATE TABLE, and a stale list produces a join that cannot run.
      liveFks = (await db.query(`SELECT
          CASE WHEN sn.nspname = 'public' THEN src.relname::text
               ELSE sn.nspname || '.' || src.relname END AS src_tbl,
          CASE WHEN tn.nspname = 'public' THEN tgt.relname::text
               ELSE tn.nspname || '.' || tgt.relname END AS tgt_tbl,
          (SELECT array_agg(sa.attname ORDER BY x.ord) FROM unnest(con.conkey) WITH ORDINALITY x(n, ord)
             JOIN pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = x.n) AS src_cols,
          (SELECT array_agg(ta2.attname ORDER BY x.ord) FROM unnest(con.confkey) WITH ORDINALITY x(n, ord)
             JOIN pg_attribute ta2 ON ta2.attrelid = con.confrelid AND ta2.attnum = x.n) AS tgt_cols
        FROM pg_constraint con
        JOIN pg_class src ON src.oid = con.conrelid
        JOIN pg_class tgt ON tgt.oid = con.confrelid
        JOIN pg_namespace sn ON sn.oid = src.relnamespace
        JOIN pg_namespace tn ON tn.oid = tgt.relnamespace
        WHERE con.contype = 'f'
          AND sn.nspname !~ '^pg_' AND sn.nspname <> 'information_schema'`)).rows;
    } catch (err) { /* keep whatever we had; a missing FK only costs the ON clause */ }

    if (!ownsText(builder, ta.value)) resetBuilder(builder);
    const { sql, added } = pick(builder, liveFks, table, column);
    ta.value = sql;
    save();
    flashSchema(table, column);
    // Flash the fragment this click produced, wherever it ended up in the statement.
    const at = sql.lastIndexOf(added);
    if (at >= 0) requestAnimationFrame(() => ta.flashRange(at, at + added.length));
  });


  // Copy / download the schema diagram, as a PNG.
  const diagram = () => schemaHost.querySelector('svg.serd');
  q('.scopy').addEventListener('click', async () => {
    const svg = diagram();
    if (!svg) { toast('Nothing to copy: this schema has no tables yet.', true); return; }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': diagramPng(svg) })]);
      toast('Copied the schema diagram as an image.');
    } catch (e) {
      toast('Could not copy: the browser blocked the clipboard. Try the download instead.', true);
    }
  });
  q('.sdl').addEventListener('click', async () => {
    const svg = diagram();
    if (!svg) { toast('Nothing to download: this schema has no tables yet.', true); return; }
    try {
      const blob = await diagramPng(svg);
      const name = `schema-${workSchema.replace(/[^\w-]+/g, '-').toLowerCase()}.png`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      toast(`Downloaded ${name}.`);
    } catch (e) {
      toast('Could not make the image: ' + (e && e.message ? e.message : 'unknown error'), true);
    }
  });

  // ---- card chrome: fold, and each card's zoom ----------------------------
  // Resizing is the browser's own handle (theme + page CSS, `resize: vertical`), so
  // there is no drag code here and none is wanted -- a hand-rolled splitter is a
  // pointer-capture bug farm and this one is free.
  root.addEventListener('click', e => {
    const b = e.target.closest('.pfold');
    if (!b || !root.contains(b)) return;
    const open = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!open));
    b.setAttribute('aria-label', open ? 'Expand this card' : 'Collapse this card');
    b.closest('.panel').classList.toggle('folded', open);
  });

  // Zoom, on each card that has a group in its head. One mechanism for all three:
  // CSS `zoom` on the element the group names, which scales layout as well as type --
  // so the SVG stays crisp, the editor's gutter tracks its text, and a wide result
  // table still scrolls rather than reflowing. Font-size alone could not do any of
  // that, because the theme sets sizes in rem.
  const ZTARGET = { schema: '.schema', editor: '.edpanes', results: '.result' };
  const zkey = which => `is302.sandbox.zoom.${id}.${which}`;
  for (const group of root.querySelectorAll('.szoom')) {
    const which = group.dataset.zoom;
    let level = parseFloat(store.get(zkey(which))) || 1;
    const apply = z => {
      z = Math.min(2, Math.max(0.5, Math.round(z * 100) / 100));
      const target = root.querySelector(ZTARGET[which]);
      if (target) target.style.zoom = z === 1 ? '' : z;
      const out = group.querySelector('output');
      if (out) out.textContent = Math.round(z * 100) + '%';
      level = z;
      store.set(zkey(which), z);
    };
    apply(level);            // a level kept from last visit has to apply and label itself
    group.addEventListener('click', e => {
      const b = e.target.closest('button[data-z]');
      if (b) apply(level + Number(b.dataset.z) * 0.1);
    });
  }

  root.querySelector('.rclose').addEventListener('click', () => closeRegion(region));

  // Rename the workspace: the pencil beside its title. An empty name goes back to the
  // number.
  const rname = q('.rname'), redit = q('.redit');
  redit.innerHTML = ICON_EDIT;
  redit.addEventListener('click', () => inlineEdit(rname, rname.textContent, v => {
    store.set(nameKey(id), v);
    rname.textContent = v;
  }));

  // ---- save to the student's account -------------------------------------
  const savebtn = q('.rsave');
  const authApi = () => window.is302 && window.is302.auth;
  const paintSave = () => {
    const a = authApi();
    savebtn.hidden = !(a && a.enabled && a.workspaces);
    savebtn.textContent = a && a.user ? 'Save workspace' : 'Sign in to save';
    savebtn.title = a && a.user
      ? 'Save this workspace to your account: tabs, question, schema, diagram layout and your changes to the data'
      : 'Saving needs an account';
  };
  document.addEventListener('auth:changed', paintSave);
  paintSave();
  savebtn.addEventListener('click', async () => {
    const a = authApi();
    if (!a || !a.user) { if (a) a.openSignIn(); return; }
    save();
    savebtn.disabled = true;
    savebtn.textContent = 'Saving…';
    try {
      const sid = await a.workspaces.save(store.get(linkKey(id)), {
        name: q('.rname').textContent, question: edq.value, schema: workSchema,
        state: JSON.stringify({ v: 1, tabs: ta.serialize(), placed: getPlaced(), log }),
      });
      store.set(linkKey(id), sid);
      persistLog();
      toast('Saved to your account.');
    } catch (e) {
      toast('Not saved: ' + (e && e.message ? e.message : e), true);
    }
    savebtn.disabled = false;
    paintSave();
  });

  const region = { id, root, ta, runbtn, schemaHost, show, save, fillSchemas,
                   schema: () => workSchema, useSchema, lastInfo: () => lastInfo,
                   savedLog: () => log,
                   setLog(l) { log = l.slice(); persistLog(); } };
  return region;
}

// ---------------------------------------------------------------------------
// Adding, closing, numbering

const holder = document.getElementById('regions');
const addbtn = document.getElementById('addregion');
// The one Reset, in the page header: one database sits behind every workspace.
const resetbtn = document.getElementById('resetdb');
const adddbbtn = document.getElementById('adddb');
const addnote = document.getElementById('addnote');

function savedIds() {
  try {
    const v = JSON.parse(store.get(REGIONS_KEY) || 'null');
    if (Array.isArray(v) && v.length) return v.slice(0, MAX_REGIONS);
  } catch (e) { /* fall through to the default */ }
  return ['r1'];
}
function saveIds() { store.set(REGIONS_KEY, JSON.stringify(regions.map(r => r.id))); }

// Stable per workspace, so its SQL and its zoom survive a neighbour being closed —
// the displayed number is just its position, and that shifts.
function freeId() {
  for (let i = 1; i <= MAX_REGIONS; i++) {
    if (!regions.some(r => r.id === 'r' + i)) return 'r' + i;
  }
  return 'r' + (regions.length + 1);
}

// The number in the title is the workspace's OWN, taken from its stable id -- not its
// position in the page. Closing Workspace 1 used to renumber everything below it, so the
// window you were reading became a different one while you looked at it. Opening a new
// workspace reuses the lowest free number, so the one you closed comes back as itself.
const numberOf = r => Number(String(r.id).slice(1)) || 1;

function renumber() {
  regions.forEach(r => {
    // Its own name if the student gave it one, else its number.
    r.root.querySelector('.rname').textContent = store.get(nameKey(r.id)) || `Workspace ${numberOf(r)}`;
    // With one workspace there is nothing to close it *to*, and a lone ✕ that wipes
    // your only editor is a trap.
    r.root.querySelector('.rclose').hidden = regions.length < 2;
  });
  addbtn.disabled = regions.length >= MAX_REGIONS;
  addnote.textContent = regions.length >= MAX_REGIONS
    ? `${MAX_REGIONS} is the limit.` : '';
}

function addRegion(id) {
  if (regions.length >= MAX_REGIONS) return null;
  const region = createRegion(id || freeId());
  // In number order, not arrival order. freeId() reuses the lowest free slot, so
  // reopening after closing Workspace 1 gives you Workspace 1 again -- and it belongs
  // back at the top rather than below Workspace 4.
  const at = regions.findIndex(r => numberOf(r) > numberOf(region));
  if (at < 0) { regions.push(region); holder.append(region.root); }
  else { regions.splice(at, 0, region); holder.insertBefore(region.root, regions[at + 1].root); }
  addSchemaHost(region.schemaHost, region.schema());   // scoped to its own schema
  region.fillSchemas(liveNsps);         // and the schemas it could be working in
  // A workspace opened onto a sample database nobody has built yet builds it.
  if (db) region.useSchema(region.schema());
  renumber();
  saveIds();
  setBusy(busy);                        // a new workspace joins whatever state we are in
  return region;
}

function closeRegion(region) {
  const i = regions.indexOf(region);
  if (i < 0 || regions.length < 2) return;
  regions.splice(i, 1);
  removeSchemaHost(region.schemaHost);
  region.root.remove();
  store.del(sqlKey(region.id));         // its SQL goes with it; it is gone from the page
  store.del(tabsKey(region.id));
  store.del(histKey(region.id));
  store.del(questionKey(region.id));
  store.del(nameKey(region.id));
  store.del(linkKey(region.id));        // the saved copy stays in the account
  store.del(logKey(region.id));
  renumber();
  saveIds();
}

// ---------------------------------------------------------------------------
// The database: one, shared, single-threaded.

// Also the one place that knows whether the controls should be live at all. A
// workspace opened after boot arrives carrying the template's pre-boot state -- the
// disabled Run and Reset the page ships with -- and something has to hand it the
// current one. A workspace opened *during* boot keeps that state, which is correct.
function setBusy(on) {
  busy = on;
  const live = !!db;
  for (const r of regions) {
    r.runbtn.disabled = on || !live;
    r.runbtn.setAttribute('aria-busy', String(on || !live));
    if (live) r.runbtn.textContent = on ? 'Running…' : 'Run ▸';
  }
  resetbtn.disabled = !live;
  resetbtn.setAttribute('aria-busy', String(!live));
  resetbtn.textContent = on ? 'Stop ■' : 'Reset sandbox ⟲';
  // Adding a database runs a long script on the one single-threaded Postgres, so it waits
  // for a query to finish rather than queueing behind it invisibly.
  adddbbtn.disabled = on || !live;
  adddbbtn.setAttribute('aria-busy', String(!live));
}

function eachShow(html, announce) { for (const r of regions) r.show(html, announce); }

// The live schema list goes to every workspace, each of which keeps its own choice of
// which one to work in. There is no page-wide choice left to make: the thing that used
// to be chosen for the whole page -- which sample database -- is a schema now, and
// schemas are per workspace.
let liveNsps = ['public'];
document.addEventListener('schema:namespaces', e => {
  liveNsps = e.detail.nsps;
  for (const r of regions) r.fillSchemas(liveNsps);
});

const catalogRow = id => catalog.find(r => r.id === id);
// The id is the fallback on purpose: a schema loaded on an earlier visit is in the picker
// before the catalog fetch lands, and `world` beats a blank option.
const catalogLabel = id => (catalogRow(id) || {}).label || id;

function datasetBlurb(id) {
  const row = DATASETS.find(d => d[0] === id);
  if (row) return `${row[1]} — ${row[2]}.`;
  const c = catalogRow(id);
  if (c) return `${c.label} — ${c.tables} table${c.tables === 1 ? '' : 's'}, ${c.rows.toLocaleString()} rows.`;
  return `Working in ${id}.`;
}

async function startAndSeed() {
  for (const r of regions) r.runbtn.textContent = 'Starting Postgres…';
  // Fetched before the boot, so a failed fetch costs no worker.
  const wanted = [...new Set(regions.map(r => r.schema()).filter(isDataset))];
  if (!wanted.length) wanted.push(DEFAULT_SCHEMA);
  await Promise.all(wanted.map(datasetSql));
  ({ db, worker } = await boot());
  seeded.clear();
  seeding.clear();              // a load cut off by Stop never finishes
  // The cap is installed against the names the sample databases WILL have, not against
  // what exists now: they are built on demand, and each one that appeared later would
  // otherwise look like a schema the student had made.
  await capOwnSchemas(db, MAX_OWN_SCHEMAS, baselineNames());
  for (const r of regions) r.runbtn.textContent = 'Loading sample data…';
  // Only the schemas some workspace is actually looking at.
  for (const id of wanted) await ensureDataset(id);
}


// Stop and Reset are one control, for the same reason they are on the lesson page:
// terminating the worker is the only way to end a running query in PGlite 0.5.4,
// and that necessarily takes the database with it. Here it re-seeds afterwards, so
// the button means "put the sandbox back how it started" — which is also the way
// to get the sample data back after dropping it. As Reset (not Stop) it asks first and
// closes every workspace but the first; the one that stays keeps its SQL.
//
// It is one database, so its one Reset (in the page header) rebuilds it for every workspace, and the
// message lands in every results pane: a result from a database that no longer exists
// is worse than no result.
async function resetDb() {
  const wasBusy = busy;
  resetbtn.disabled = true;
  resetbtn.setAttribute('aria-busy', 'true');   // busy, not forbidden — see theme.css
  resetbtn.textContent = 'Restarting…';
  for (const r of regions) r.runbtn.disabled = true;
  for (const r of regions) r.setLog([]);    // the edits go with the database
  db = null;
  worker.terminate();
  clearSchema('Rebuilding the database…');   // gone as of this line -- say so immediately
  try {
    await startAndSeed();
    // No "your SQL is still in the editor": it is on screen above this line.
    const msg = `${wasBusy ? 'Query stopped. ' : ''}Sandbox rebuilt.`;
    eachShow(`<p class="dbok">${msg}</p>`, msg);
    const mine = db;
    syncSchema(mine, () => db === mine);
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    eachShow(`<p class="dberr">Could not restart Postgres: ${esc(msg)}</p>`, 'Error: ' + msg);
  }
  setBusy(false);
}

// ---------------------------------------------------------------------------
// Adding and removing a public database
//
// Both go through capOwnSchemas again. The cap is an event trigger holding a literal list
// of the schemas that are the page's rather than the student's, so that list has to be
// rebuilt whenever it changes -- otherwise a database the student just added counts
// against the three they are allowed to create, which is exactly the limit this feature
// is not supposed to touch.

const dlg = document.getElementById('dbcatalog');
const dlgList = document.getElementById('dbcatlist');
const dlgFilter = document.getElementById('dbcatfilter');
const dlgSlots = document.getElementById('dbcatslots');

const fmt = n => Number(n).toLocaleString();
const sizeOf = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';

// What the shape columns say. Spelled out rather than left as bare numbers: "13 joins"
// is what a student is choosing on, and "13 FKs" is a word from the wrong vocabulary.
function shapeOf(r) {
  const bits = [`${r.tables} table${r.tables === 1 ? '' : 's'}`];
  if (r.fks) bits.push(`${r.fks} way${r.fks === 1 ? '' : 's'} to join`);
  else bits.push('no joins');
  if (r.selfFks) bits.push('references itself');
  return bits.join(' · ');
}

function renderCatalog() {
  const q = dlgFilter.value.trim().toLowerCase();
  const free = MAX_ADDED - added.length;
  // "slots" is plural because MAX_ADDED is: it counts the slots, not the free ones.
  dlgSlots.textContent = free > 0
    ? `${free} of ${MAX_ADDED} slots free`
    : `Both slots are full. Remove one to add another.`;

  dlgList.textContent = '';
  if (catalogErr) {
    const li = document.createElement('li');
    li.className = 'dbpick-empty';
    li.textContent = `The list of databases did not load (${catalogErr}). Reload the page to try again.`;
    dlgList.append(li);
    return;
  }
  const rows = catalog.filter(r => !q
    || r.label.toLowerCase().includes(q) || r.teaches.toLowerCase().includes(q) || r.id.includes(q));
  if (!rows.length) {
    const li = document.createElement('li');
    li.className = 'dbpick-empty';
    li.textContent = q ? `Nothing matches "${dlgFilter.value.trim()}".` : 'Loading…';
    dlgList.append(li);
    return;
  }
  for (const r of rows) {
    const here = added.includes(r.id);
    const li = document.createElement('li');
    li.className = 'dbpick-row' + (here ? ' in' : '');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = here ? 'chip alt' : 'chip';
    b.dataset.id = r.id;
    b.dataset.act = here ? 'remove' : 'add';
    b.textContent = here ? 'Remove' : 'Add';
    // A full sandbox disables the Adds and leaves the Removes alone, which is the only
    // way out of being full.
    b.disabled = !here && free <= 0;
    li.innerHTML =
      `<span class="dbpick-name">${esc(r.label)}</span>`
      + `<span class="dbpick-shape">${esc(shapeOf(r))}</span>`
      + `<span class="dbpick-rows">${fmt(r.rows)} rows</span>`
      + `<span class="dbpick-size">${sizeOf(r.bytes)}</span>`
      + `<p class="dbpick-teaches">${esc(r.teaches)}</p>`;
    li.append(b);
    dlgList.append(li);
  }
}

async function addDataset(id) {
  const row = catalogRow(id);
  if (!row || added.includes(id) || added.length >= MAX_ADDED || !db) return;
  adddbbtn.disabled = true;
  // In the list BEFORE the schema is created, so the cap counts it as the page's. The
  // other order makes the student's own third schema disappear for as long as the load
  // takes, and trips the cap if they already have three.
  added = [...added, id];
  saveAdded();
  renderCatalog();
  // In the Schema lists straight away too, not when the rows land: Olympics is 38 MB of
  // INSERTs, and a database you were just told was added should not be missing from the
  // list you were told to pick it in for the half-minute it takes to build. Picking it
  // early is safe -- useSchema calls ensureDataset, which joins the load already running.
  for (const r of regions) r.fillSchemas(liveNsps);
  const mine = db;
  try {
    await capOwnSchemas(db, MAX_OWN_SCHEMAS, baselineNames());
    await ensureDataset(id);
    if (db !== mine) return;                       // Reset swapped the database out
    syncSchema(mine, () => db === mine);
    for (const r of regions) r.fillSchemas(liveNsps);
    toast(`${row.label} loaded. Pick it in a workspace's Schema list.`);
  } catch (e) {
    added = added.filter(x => x !== id);
    saveAdded();
    seeded.delete(id);
    try { if (db === mine) await db.exec(`DROP SCHEMA IF EXISTS ${qi(id)} CASCADE`); } catch (e2) { /* never loaded */ }
    try { if (db === mine) await capOwnSchemas(db, MAX_OWN_SCHEMAS, baselineNames()); } catch (e2) { /* the reset will */ }
    renderCatalog();
    for (const r of regions) r.fillSchemas(liveNsps);   // and out of the Schema lists again
    toast(`Could not load ${row.label}: ${e && e.message ? e.message : e}`, true);
  }
  setBusy(busy);
}

async function removeDataset(id) {
  if (!added.includes(id) || !db) return;
  const label = catalogLabel(id);
  adddbbtn.disabled = true;
  const mine = db;
  try {
    await db.exec(`DROP SCHEMA IF EXISTS ${qi(id)} CASCADE`);
    seeded.delete(id);
    added = added.filter(x => x !== id);
    saveAdded();
    await capOwnSchemas(db, MAX_OWN_SCHEMAS, baselineNames());
    if (db !== mine) return;
    syncSchema(mine, () => db === mine);
    // A workspace that was working in it has nowhere to be; fillSchemas moves it to public.
    for (const r of regions) r.fillSchemas(liveNsps);
    renderCatalog();
    toast(`${label} removed.`);
  } catch (e) {
    renderCatalog();
    toast(`Could not remove ${label}: ${e && e.message ? e.message : e}`, true);
  }
  setBusy(busy);
}

adddbbtn.addEventListener('click', async () => {
  renderCatalog();                 // something on screen before the fetch resolves
  dlgFilter.value = '';            // a filter left from last time is a list with things missing
  dlgList.scrollTop = 0;           // and a list that opens half way down is one you have to find your place in
  dlg.showModal();
  await loadCatalog();
  renderCatalog();
  dlgFilter.focus();
});
document.getElementById('dbcatclose').addEventListener('click', () => dlg.close());
dlgFilter.addEventListener('input', renderCatalog);
dlgList.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  if (b.dataset.act === 'add') addDataset(b.dataset.id);
  else removeDataset(b.dataset.id);
});
// Clicking the backdrop closes it, the way the sign-in dialog does: the <dialog> element
// itself is what the backdrop hit-tests as.
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

// ---------------------------------------------------------------------------
// Boot

for (const id of savedIds()) addRegion(id);
if (!regions.length) addRegion('r1');

// While a query runs the button is Stop, and stopping cannot wait on a dialog. As Reset
// it asks first, and puts the page back how it started: one workspace, fresh data.
const confirmDlg = document.getElementById('resetconfirm');
resetbtn.addEventListener('click', () => {
  if (busy) { resetDb(); return; }
  confirmDlg.returnValue = '';
  confirmDlg.showModal();
});
confirmDlg.addEventListener('close', () => {
  if (confirmDlg.returnValue !== 'reset') return;
  // Keep the lowest-numbered workspace, which is Workspace 1 whenever it is open.
  for (const r of regions.slice(1)) closeRegion(r);
  resetDb();
});

// ---------------------------------------------------------------------------
// Opening a saved workspace. It always lands as a new workspace, on a fresh copy of the
// sample databases its changes touch, with those changes run again on top.
const wsdlg = document.getElementById('wsdlg');
const wslist = document.getElementById('wslist');
const wsnote = wsdlg.querySelector('.wsnote');
const openbtn = document.getElementById('opensaved');
const wsSay = m => { wsnote.textContent = m; };
const authApi = () => window.is302 && window.is302.auth;
const paintOpen = () => { const a = authApi(); openbtn.hidden = !(a && a.user && a.workspaces); };
document.addEventListener('auth:changed', paintOpen);
paintOpen();
document.getElementById('wsclose').addEventListener('click', () => wsdlg.close());

async function openSaved(w) {
  if (regions.length >= MAX_REGIONS) { wsSay(`${MAX_REGIONS} workspaces are open, which is the limit. Close one first.`); return; }
  if (!db || busy) { wsSay('The sandbox is busy. Try again when it finishes.'); return; }
  const open = w.mine && regions.find(r => store.get(linkKey(r.id)) === w.id);
  if (open) { wsdlg.close(); open.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); toast('That workspace is already open.'); return; }
  let st;
  try { st = JSON.parse(w.state); } catch (e) { wsSay('That saved workspace could not be read.'); return; }
  const log = Array.isArray(st.log) ? st.log : [];
  const id = freeId();
  if (st.tabs) store.set(tabsKey(id), JSON.stringify(st.tabs)); else store.del(tabsKey(id));
  store.set(questionKey(id), w.question || '');
  // A default "Workspace 3" is a position, not a name: the new one gets its own number.
  const named = w.name && !/^Workspace \d+$/.test(w.name) ? w.name : '';
  store.set(nameKey(id), w.mine ? named : `${w.ownerEmail || 'Student'}: ${named || 'workspace'}`);
  store.set(nsKey(id), w.schema || DEFAULT_SCHEMA);
  // Only your own saves are linked; the instructor's copy of a student's saves as his own.
  if (w.mine) store.set(linkKey(id), w.id); else store.del(linkKey(id));
  store.del(logKey(id));
  putPlaced(st.placed);
  wsdlg.close();
  setBusy(true);
  let failed = 0, err = null;
  try {
    const fresh = [...new Set([w.schema, ...log.map(e => e.schema)])].filter(isDataset);
    for (const s of fresh) {
      for (const r of regions) r.runbtn.textContent = `Rebuilding ${s}…`;
      await freshDataset(s);
    }
    // The other open workspaces share this database: their edits in the rebuilt schemas
    // go back first, so opening this one costs them nothing.
    for (const r of regions) await replayLog(r.savedLog().filter(e => fresh.includes(e.schema)));
    failed = await replayLog(log);
  } catch (e) { err = e && e.message ? e.message : String(e); }
  const r = addRegion(id);
  r.setLog(log);
  setBusy(false);
  const mine = db;
  syncSchema(mine, () => db === mine);
  const msg = err ? `Opened, but its data could not be rebuilt: ${err}`
    : `Opened. ${log.length ? `${log.length} saved change${log.length === 1 ? '' : 's'} restored${failed ? `, ${failed} failed` : ''}.` : 'No saved changes to the data.'}`;
  r.show(`<p class="${err ? 'dberr' : 'dbok'}">${esc(msg)}</p>`, msg);
  r.root.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function wsRow(w) {
  const row = document.createElement('div');
  row.className = 'wsrow';
  const info = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = w.name || 'Untitled workspace';
  const sm = document.createElement('small');
  const when = w.savedAt ? w.savedAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  sm.textContent = [w.mine ? '' : (w.ownerName || w.ownerEmail), w.schema, when && 'saved ' + when, w.question]
    .filter(Boolean).join(' · ');
  info.append(b, sm);
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'chip';
  open.textContent = 'Open';
  open.addEventListener('click', () => openSaved(w));
  row.append(info, open);
  if (w.mine) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chip';
    del.textContent = 'Delete';
    let armed = false;
    del.addEventListener('click', async () => {
      if (!armed) { armed = true; del.textContent = 'Delete for good?'; return; }
      del.disabled = true;
      try {
        await authApi().workspaces.remove(w.id);
        for (const r of regions) if (store.get(linkKey(r.id)) === w.id) { store.del(linkKey(r.id)); store.del(logKey(r.id)); }
        row.remove();
      } catch (e) { wsSay('Not deleted: ' + (e && e.message ? e.message : e)); del.disabled = false; }
    });
    row.append(del);
  }
  return row;
}

openbtn.addEventListener('click', async () => {
  const a = authApi();
  wslist.textContent = '';
  wsSay('Loading…');
  wsdlg.showModal();
  try {
    const instructor = Boolean(window.is302.isAdmin && window.is302.isAdmin());
    const rows = instructor ? await a.workspaces.listAll() : await a.workspaces.list();
    wsSay(rows.length ? '' : 'Nothing saved yet. Use Save workspace at the top of any workspace.');
    const group = (title, list) => {
      if (!list.length) return;
      if (title) { const h = document.createElement('p'); h.className = 'wsgroup'; h.textContent = title; wslist.append(h); }
      for (const w of list) wslist.append(wsRow(w));
    };
    group(instructor ? 'Yours' : '', rows.filter(w => w.mine));
    group('Students', rows.filter(w => !w.mine));
  } catch (e) {
    wsSay('Could not load saved workspaces. ' + (e && e.message ? e.message : ''));
  }
});

addbtn.addEventListener('click', () => {
  const r = addRegion();
  if (r) r.root.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

// The debounce in each editor means the last few hundred ms of typing would be lost to
// a reload or a tab close; these two close that window. pagehide, not unload — unload
// is unreliable on mobile and blocks the back/forward cache.
const saveAll = () => { for (const r of regions) r.save(); };
addEventListener('pagehide', saveAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveAll(); });

(async () => {
  try {
    clearSchema('Starting Postgres and loading the sample data…');
    // Before the boot, because the databases a student added on an earlier visit are
    // named in localStorage and their data/<id>.sql has to exist. One that has since left
    // the catalog is dropped here rather than 404ing in the middle of seeding and taking
    // the whole sandbox down with it.
    await loadCatalog();
    if (!catalogErr) {
      const known = added.filter(id => catalog.some(r => r.id === id));
      if (known.length !== added.length) { added = known; saveAdded(); }
    }
    await startAndSeed();
    // Saved workspaces get their edits back.
    const replayed = new Map();
    for (const r of regions) {
      if (!r.savedLog().length) continue;
      for (const x of regions) x.runbtn.textContent = 'Restoring saved changes…';
      replayed.set(r, await replayLog(r.savedLog()));
    }
    setBusy(false);
    const mine = db;
    syncSchema(mine, () => db === mine);
    for (const r of regions) {
      const blurb = datasetBlurb(r.schema());
      const failed = replayed.get(r);
      const note = replayed.has(r) ? ` Your saved changes were restored${failed ? `, except ${failed} that failed` : ''}.` : '';
      r.show(`<p class="dbok">Sandbox ready. ${blurb}${note}</p>`, 'Sandbox ready.');
    }
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    for (const r of regions) r.runbtn.textContent = 'Postgres unavailable';
    clearSchema('Postgres did not start.');   // or the pane loads forever
    eachShow(`<p class="dberr">Could not start Postgres: ${esc(msg)}</p>`, 'Error: ' + msg);
  }
})();

// ctrl/cmd+enter is the editor's own keymap (onRun, where each ta is created). A keydown
// listener out here never sees those keys once CodeMirror owns the editing surface.

// ---------------------------------------------------------------------------
// For "Ask the TA" (askta.js; feature-flagged off in features.js). Two things only:
// a small snapshot of the workspace the student last touched, and one read-only query.
// The TA gets the shape of the problem -- schema, a few sample rows, their SQL, the last
// run, recent history -- never the tables' data, which it can ask for a sliver of instead.
const clipCell = v => { const t = v == null ? 'NULL' : v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ')
  : typeof v === 'object' ? JSON.stringify(v) : String(v); return t.length > 60 ? t.slice(0, 57) + '...' : t; };
const asTable = (fields, rows) => [fields.join(' | '), ...rows.map(r => fields.map(f => clipCell(r[f])).join(' | '))].join('\n');

async function inSchema(schema, fn) {
  const qn = '"' + schema.replace(/"/g, '""') + '"';
  await db.exec(schema === 'public' ? 'SET search_path TO public' : `SET search_path TO ${qn}, public`);
  return fn();
}

window.is302Sandbox = {
  async snapshot() {
    const r = activeRegion || regions[0];
    if (!r) return 'No workspace.';
    const schema = r.schema();
    const out = [`Page: Sandbox. Workspace schema: ${schema}${isDataset(schema) ? ' (a sample database)' : ''}.`];
    if (db && !busy) {
      try {
        const cols = (await db.query(`
          SELECT c.relname AS t, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS typ, a.attnotnull AS nn,
                 EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)) AS pk
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
           WHERE c.relkind = 'r' AND n.nspname = $1 ORDER BY c.relname, a.attnum`, [schema])).rows;
        const fks = (await db.query(`
          SELECT src.relname AS s, pg_get_constraintdef(k.oid) AS def
            FROM pg_constraint k JOIN pg_class src ON src.oid = k.conrelid
            JOIN pg_namespace n ON n.oid = src.relnamespace
           WHERE k.contype = 'f' AND n.nspname = $1`, [schema])).rows;
        const tables = [...new Set(cols.map(c => c.t))].slice(0, 15);
        out.push('\n## Tables');
        for (const t of tables) {
          const cs = cols.filter(c => c.t === t).map(c => `${c.col} ${c.typ}${c.pk ? ' PK' : ''}${c.nn && !c.pk ? ' NOT NULL' : ''}`);
          out.push(`${t} (${cs.join(', ')})`);
          for (const f of fks.filter(f => f.s === t)) out.push(`  ${f.def}`);
        }
        // Every value of a short text column that has only a few: the TA can then see that
        // 'mexican' is really 'Mexican' without a look-up -- three sample rows alone once led
        // it to say the value did not exist at all.
        out.push('\n## Values of short text columns (all distinct values, when 25 or fewer)');
        for (const c of cols.filter(c => /^(character|text)/.test(c.typ) && tables.includes(c.t))) {
          const qt = '"' + schema.replace(/"/g, '""') + '"."' + c.t.replace(/"/g, '""') + '"';
          const qc = '"' + c.col.replace(/"/g, '""') + '"';
          const d = await db.query(`SELECT DISTINCT ${qc} AS v FROM ${qt} WHERE ${qc} IS NOT NULL LIMIT 26`);
          if (d.rows.length && d.rows.length <= 25 && d.rows.every(r => String(r.v).length <= 40))
            out.push(`${c.t}.${c.col}: ${d.rows.map(r => `'${r.v}'`).sort().join(', ')}`);
        }
        out.push('\n## Sample rows (3 per table; NOT the whole table)');
        for (const t of tables) {
          const qt = '"' + schema.replace(/"/g, '""') + '"."' + t.replace(/"/g, '""') + '"';
          const res = await db.query(`SELECT * FROM ${qt} LIMIT 3`);
          out.push(`${t}:\n${asTable(res.fields.map(f => f.name), res.rows)}`);
        }
      } catch (e) { out.push(`(Could not read the schema: ${e.message})`); }
    } else out.push('(A query is running, so the schema was not read.)');

    const sel = r.ta.value.slice(r.ta.selectionStart, r.ta.selectionEnd).trim();
    out.push(`\n## Editor (tab "${r.ta.tabName()}")\n\`\`\`sql\n${r.ta.value.slice(0, 4000)}\n\`\`\``);
    if (sel) out.push(`Selected text:\n\`\`\`sql\n${sel.slice(0, 2000)}\n\`\`\``);

    const last = r.lastInfo();
    if (last) {
      out.push(`\n## Last run\n\`\`\`sql\n${last.sql.slice(0, 4000)}\n\`\`\``);
      if (last.error) out.push(`It failed: ${last.error}`);
      else (last.results || []).forEach((res, i) => {
        if (!res.fields || !res.fields.length) { out.push(`Result ${i + 1}: no rows returned (${res.affectedRows || 0} rows affected).`); return; }
        out.push(`Result ${i + 1}: ${res.rows.length}${res.truncated ? '+ (cut off)' : ''} rows. First rows:\n` +
          asTable(res.fields.map(f => f.name), res.rows.slice(0, 10)));
      });
    } else out.push('\n## Last run\nNothing run yet in this workspace.');

    const hist = (r.ta.serialize().history || []).slice(0, 5);
    if (hist.length) out.push('\n## Recent statements (newest first)\n' + hist.map(h => `${h.ok ? 'ran' : 'failed'}: ${h.sql.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n'));
    return out.join('\n');
  },

  /** One read-only query for the TA: rolled back, at most 30 rows, as text. */
  async query(sql) {
    if (!db) return 'The database is not running.';
    if (busy) return 'A query of the student\'s is running; no look-up was made.';
    const r = activeRegion || regions[0];
    let open = false;          // never touch a transaction the student has open
    try { await db.exec('SAVEPOINT _is302_probe'); open = true; await db.exec('RELEASE SAVEPOINT _is302_probe'); } catch (e) { /* none */ }
    if (open) return 'The student has a transaction open; no look-up was made.';
    const stmt = String(sql).trim().replace(/;+\s*$/, '');
    try {
      await inSchema(r ? r.schema() : 'public', () => db.exec('BEGIN READ ONLY'));
      await db.exec(`DECLARE _is302_ta NO SCROLL CURSOR FOR ${stmt}`);
      const res = await db.query('FETCH 31 FROM _is302_ta');
      const more = res.rows.length > 30;
      return asTable(res.fields.map(f => f.name), res.rows.slice(0, 30)) + (more ? '\n(more rows exist)' : `\n(${res.rows.length} rows)`);
    } catch (e) {
      return 'The query failed: ' + (e && e.message ? e.message : String(e));
    } finally {
      try { await db.exec('ROLLBACK'); } catch (e) { /* nothing open */ }
    }
  },
};
