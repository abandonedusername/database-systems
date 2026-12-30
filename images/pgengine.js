// The PGlite engine, shared. Everything here is page-independent: resolving
// CDN-vs-vendored, starting the worker, and turning one statement's result into
// HTML. The page wiring lives in the pages' own modules — db.js for the lesson's
// "Try it" pane, sandbox.js for the full-page Sandbox — so the site has exactly
// one PGlite bootstrap, one worker protocol, and one result renderer.
//
// PGlite is a WASM build of Postgres — no server. Must be *served* (http/https,
// not file://). Loads from the jsdelivr CDN by default and falls back to the
// vendored copy in vendor/pglite/ if the CDN can't be reached. Both are pinned
// to v0.5.4 so they match. Append ?pg=local to force the local copy (offline).
import { splitStatements, describe } from './sqlsplit.js';

const PGLITE_VERSION = '0.5.4';
const CDN = `https://cdn.jsdelivr.net/npm/@electric-sql/pglite@${PGLITE_VERSION}/dist/worker/index.js`;
const LOCAL = './vendor/pglite/worker/index.js';

// How long the CDN gets before we stop waiting for it. A blocked or unresolvable
// host fails in milliseconds and the fallback below is invisible; a filtering proxy
// that swallows the packets instead does not fail at all, and the browser sits on
// the import until its own timeout -- measured at 32 s, with the whole page stuck on
// "Starting Postgres". A classroom is exactly where that happens, to everyone at
// once, and the copy that makes the wait pointless is already on our own origin.
const CDN_WAIT_MS = 3000;

// The page needs PGliteWorker (the client half); the worker needs PGlite itself.
// Resolve the source once and hand it to the worker as ?src= so the two agree.
let PGliteWorker, src = 'local', resolved = false;

async function loadPGlite() {
  if (!location.search.includes('pg=local')) {
    try {
      // Race, don't await: a hung import never rejects. The loser keeps loading in
      // the background and is simply ignored -- it costs nothing once we have a copy.
      const mod = await Promise.race([
        import(CDN),
        new Promise((_, no) => setTimeout(() => no(new Error('CDN slow')), CDN_WAIT_MS)),
      ]);
      PGliteWorker = mod.PGliteWorker; src = 'cdn'; return;
    } catch (e) { console.warn('PGlite CDN unavailable — using vendored copy.', e); }
  }
  PGliteWorker = (await import(LOCAL)).PGliteWorker;
}

/**
 * Start a fresh Postgres in a new Web Worker. Postgres runs in the worker, not on
 * the page, so a runaway query blocks only the worker and the tab stays alive —
 * and terminating that worker is the only way to end a running query (PGlite 0.5.4
 * has no cancel API, and statement_timeout is accepted but never fires).
 * @returns {Promise<{db: object, worker: Worker}>}
 */
export async function boot() {
  if (!resolved) { await loadPGlite(); resolved = true; }
  const worker = new Worker(new URL(`./pglite-worker.js?src=${src}`, import.meta.url), { type: 'module' });
  // A fresh id per tab keeps one database per tab. PGliteWorker otherwise holds a
  // leader election across tabs with the same id and they'd share one database.
  const db = new PGliteWorker(worker, { id: crypto.randomUUID() });
  await db.waitReady;
  return { db, worker };
}

/**
 * Cap how many schemas of their own a student can keep, on top of whatever is already
 * in the database when this is called.
 *
 * Enforced by Postgres, not by reading their SQL: an event trigger cannot be got round
 * by a spelling we did not anticipate, and because db.exec() runs a script as one
 * transaction the refusal rolls the whole script back rather than leaving half of it
 * applied. Call it *after* seeding — whatever exists at that moment is the baseline,
 * the textbook's schemas rather than the student's, and is baked into the trigger as a
 * literal list. Holding that list in a table instead would put a table in the diagram
 * that belongs to no lesson.
 *
 * @param db   the PGlite handle to install into
 * @param max  how many of their own they may keep
 * @returns {Promise<string[]>} the baseline names, for a caller that wants to tell its
 *   own schemas from the student's
 */
export async function capOwnSchemas(db, max = 3, baseline = null) {
  // A caller that seeds lazily has to name its schemas up front: the Sandbox's sample
  // databases are created the first time a workspace asks for one, long after this
  // runs, and reading the catalog now would count every one of them against the
  // student. Callers whose database is already whole just let it look.
  const names = baseline || (await db.query(
    `SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'`
  )).rows.map(r => r.nspname);
  const lit = (names.length ? names : ['public'])
    .map(n => `'` + String(n).replace(/'/g, `''`) + `'`).join(', ');
  await db.exec(`
CREATE OR REPLACE FUNCTION public._is302_schema_cap() RETURNS event_trigger
LANGUAGE plpgsql AS $cap$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_namespace
   WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
     AND nspname <> ALL (ARRAY[${lit}]::name[]);
  IF n > ${max} THEN
    RAISE EXCEPTION 'You can keep ${max} schemas of your own at a time. Drop one first, with DROP SCHEMA <name> CASCADE;';
  END IF;
END $cap$;
DROP EVENT TRIGGER IF EXISTS _is302_schema_cap;
CREATE EVENT TRIGGER _is302_schema_cap ON ddl_command_end
  WHEN TAG IN ('CREATE SCHEMA') EXECUTE FUNCTION public._is302_schema_cap();`);
  return names;
}

export const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Display cap. The query still runs in full — this only limits how many rows we
// build into the DOM, which is what actually kills the page. Each page picks its
// own: the lesson's pane is a 320px column, the Sandbox has the whole page.
export const MAX_ROWS = 200;

/**
 * One statement's result, as HTML plus a one-line spoken summary.
 * @param r     a single element of db.exec()'s array; rows may be objects or, with
 *              rowMode 'array', arrays (needed when two columns share a name)
 * @param max   display cap (rows built into the DOM)
 * @param hint  extra sentence appended to the "rows withheld" note, or ''
 * @param numbered  prepend a row-number column
 * @returns {{html: string, announce: string, rows: number|null}} rows is null for a
 *   statement that returned no result set (DDL, most DML)
 */
export function renderResult(r, max = MAX_ROWS, hint = '', numbered = false) {
  const fields = r && r.fields;
  if (!fields || !fields.length) {           // DDL / DML with no result set
    const n = r && r.affectedRows;
    const msg = `OK${n != null ? ` — ${n} row${n === 1 ? '' : 's'} affected` : ''}.`;
    return { html: `<p class="dbok">${msg}</p>`, announce: msg, rows: null };
  }
  const cols = fields.map(f => f.name);
  const num = numbered ? '<th scope="col" class="rn">#</th>' : '';
  const head = '<tr>' + num + cols.map(c => `<th scope="col">${esc(c)}</th>`).join('') + '</tr>';
  const capped = r.rows.slice(0, max);
  // A jsonb column arrives from PGlite already parsed, so an object or an array cell
  // used to render as the string "[object Object]" — which is what unit4-module1's
  // whole lesson is looking at. Stringify those back to JSON before escaping.
  // A Date is shown the way psql would, from its UTC fields: PGlite parses a `date` as
  // UTC midnight, and the browser's own toString() shifted it into the local zone --
  // 2013-07-01 rendered as "Sun Jun 30 2013 18:00:00 GMT-0600", the wrong day.
  const iso = d => d.toISOString().slice(0, 19).replace('T', ' ').replace(/ 00:00:00$/, '');
  const cell = v => v === null ? '<em>NULL</em>'
    : v instanceof Date ? esc(iso(v))
    : esc(typeof v === 'object' ? JSON.stringify(v) : v);
  const body = capped.length
    ? capped.map((row, i) => '<tr>' + (numbered ? `<td class="rn">${i + 1}</td>` : '')
        + cols.map((c, k) => `<td>${cell(Array.isArray(row) ? row[k] : row[c])}</td>`).join('') + '</tr>').join('')
    : `<tr><td colspan="${cols.length + (numbered ? 1 : 0)}"><em>0 rows</em></td></tr>`;
  const n = r.rows.length;
  const note = n > max
    ? (r.truncated
        ? `<p class="dbnote">Showing the first ${max} of the ${n.toLocaleString()} rows loaded.${hint}</p>`
        : `<p class="dbnote">Showing the first ${max} of ${n.toLocaleString()} rows — the query ran in full.${hint}</p>`)
    : '';
  return {
    html: `<table><thead>${head}</thead><tbody>${body}</tbody></table>${note}`,
    announce: `${n.toLocaleString()} row${n === 1 ? '' : 's'} returned${n > max ? `, first ${max} shown` : ''}.`,
    rows: n
  };
}

/**
 * A run's results as the Sandbox shows them: one card per statement, a header with
 * "Result" (numbered when there are several) and its row count, then the rows, numbered.
 * A statement with no result set is just its header, saying what it did. The Sandbox
 * draws its own (it adds copy/download buttons and drag-to-rearrange); every other
 * runner -- lesson panes, exercises, quiz and exam pages -- uses this, so the four look
 * alike. Styles: .rcards / .rblock / .rcard-h / .rbody in theme.css.
 * @param out  db.exec()'s array (or one result)
 * @param ms   how long the run took, or null to leave the timing line off
 * @param sql  the SQL that ran, so a command can be described ("Created table x")
 * @returns {{html: string, announce: string}}
 */
export function renderCards(out, ms = null, sql = '') {
  // PGlite's affectedRows is a running total over the whole script; each card wants its own.
  const list = (Array.isArray(out) ? out : [out]).map((r, i, all) =>
    r && r.affectedRows != null && i ? { ...r, affectedRows: r.affectedRows - (all[i - 1]?.affectedRows ?? 0) } : r);
  const stmts = splitStatements(sql || '');
  const said = i => stmts.length === list.length ? describe(stmts[i], list[i] && list[i].affectedRows) : null;
  const done = list.map(r => renderResult(r, MAX_ROWS, '', true));
  const blocks = done.map(({ html, rows, announce }, i) => {
    const title = list.length > 1 ? `<b>Result ${i + 1}</b>` : '<b>Result</b>';
    const count = rows == null ? esc(said(i) || announce.replace(/^OK( — )?/, '').replace(/\.$/, '') || 'done')
      : `${rows.toLocaleString()} row${rows === 1 ? '' : 's'}`;
    const body = rows == null ? '' : `<div class="rbody">${html}</div>`;
    return `<section class="rblock${rows == null ? ' rcmd' : ''}"><div class="rcard-h">${title}<span>${count}</span></div>${body}</section>`;
  }).join('');
  const n = `${list.length} statement${list.length === 1 ? '' : 's'}`;
  return {
    html: `<div class="rcards"><div class="rrow">${blocks}</div></div>`
      + (ms == null ? '' : `<p class="dbnote">${n} · ${Math.round(ms)} ms</p>`),
    announce: `${n} ran. ${done[done.length - 1].announce}`
  };
}
