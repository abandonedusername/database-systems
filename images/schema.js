// The live schema diagram under the "Try it" pane. Imported by db.js, which calls
// syncSchema() after every run and after every Reset.
//
// How it knows the schema changed: it doesn't look at the student's SQL at all. It
// asks Postgres. After each run we re-read pg_catalog and compare a fingerprint of
// the answer to what is currently drawn; we redraw only when that string differs.
// That is the whole change-detection story, and it is correct for free in the cases
// that matter:
//   - a run that was pure DML (or a SELECT) fingerprints identically -> no redraw;
//   - a CREATE TABLE that *failed* left no catalog rows behind (db.exec() is one
//     implicit transaction), so it also fingerprints identically -> no redraw.
// PGlite's `live` extension cannot do this job: a trigger on pg_class is accepted
// but never fires, because catalog writes bypass the executor. Don't try it again.
//
// ---------------------------------------------------------------------------
// Why this is SVG and not HTML tiles
//
// It used to be a stack of <div> tiles with an SVG overlay drawing FK elbows in a
// 16px gutter. That meant two coordinate systems: the tiles laid out by the browser,
// the elbows measured from offsetTop/offsetLeft afterwards and re-measured on every
// resize. It could only ever draw an elbow in the gutter, never a real connector
// between two boxes, and a diagram whose boxes stack in one narrow column does not
// read as a diagram.
//
// Everything now lives in one <svg> with a computed viewBox: boxes, rows, connectors
// and multiplicity labels share one coordinate space, so placement is arithmetic
// rather than measurement, and the whole thing scales, exports and scrolls as a unit.
//
// Notation is **UML**, not crow's feet: `1..1` / `0..1` at the parent end and `0..*`
// at the child end, matching the class diagrams this course teaches in RAFT and
// examines on. Everything user-supplied (table and column names) goes in via
// textContent, never string interpolation.
import { publishSchema, clearPublishedSchema } from './cmeditor.js';


// Every ordinary table the student can see, in declaration order, with the three
// things the lesson is about: the real type, NOT NULL, and the keys.
//
// Every non-system schema, not just `public`. A student who runs CREATE SCHEMA has
// made a thing the course teaches, and a diagram that silently ignores it teaches
// them that it did not work. Tables outside `public` carry their schema in the name
// -- `analytics.summary` -- because that is what you have to type to query them, and
// because two schemas may hold a table of the same name.
const NSP_OK = `n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'`;
const COLS_SQL = `
SELECT n.nspname AS nsp, c.relname AS tbl,
       a.attname AS col,
       format_type(a.atttypid, a.atttypmod) AS typ,
       a.attnotnull AS nn,
       EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary
               AND a.attnum = ANY(i.indkey)) AS pk,
       EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisunique
               AND NOT i.indisprimary AND a.attnum = ANY(i.indkey)) AS uq
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE c.relkind = 'r' AND ${NSP_OK}
ORDER BY 1, 2, a.attnum`;

// Which schemas exist, tables or not. A schema a student has just created and not
// filled yet still has to reach the page, so this cannot be derived from the columns.
const NSPS_SQL = `
SELECT n.nspname AS nsp FROM pg_namespace n WHERE ${NSP_OK} ORDER BY 1`;

// One row per foreign key, with the referencing and referenced columns in order.
const FKS_SQL = `
SELECT sn.nspname AS src_nsp, src.relname AS src_tbl,
       tn.nspname AS tgt_nsp, tgt.relname AS tgt_tbl,
  (SELECT array_agg(sa.attname ORDER BY x.ord)
     FROM unnest(con.conkey) WITH ORDINALITY x(n, ord)
     JOIN pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = x.n) AS src_cols,
  (SELECT array_agg(ta.attname ORDER BY x.ord)
     FROM unnest(con.confkey) WITH ORDINALITY x(n, ord)
     JOIN pg_attribute ta ON ta.attrelid = con.confrelid AND ta.attnum = x.n) AS tgt_cols,
  (SELECT bool_and(sa.attnotnull)
     FROM unnest(con.conkey) x(n)
     JOIN pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = x.n) AS src_nn
FROM pg_constraint con
JOIN pg_class src ON src.oid = con.conrelid
JOIN pg_class tgt ON tgt.oid = con.confrelid
JOIN pg_namespace sn ON sn.oid = src.relnamespace
JOIN pg_namespace tn ON tn.oid = tgt.relnamespace
WHERE con.contype = 'f'
  AND sn.nspname !~ '^pg_' AND sn.nspname <> 'information_schema'
ORDER BY 1, 2`;

// Postgres' own spelling, with only the three synonyms that are long enough to wrap
// the pane rewritten to the spelling the student actually typed. `integer`, `numeric(10,2)`,
// `text`, `boolean` and the rest stay verbatim: the exact type string is the lesson.
const typeLabel = t => String(t)
  .replace(/^character varying/, 'varchar')
  .replace(/^character(?! varying)/, 'char')
  .replace(/ without time zone$/, '')
  .replace(/ with time zone$/, 'tz');

const NS = 'http://www.w3.org/2000/svg';

// Geometry. Fixed rather than measured: one coordinate space means the box height is
// a function of its column count, so nothing needs laying out before it can be drawn.
const NODE_W = 216;
const HEAD_H = 26;
const ROW_H = 17;      // 11.5px type in a 17px row -- the density SQL Studio sets
const PAD = 10;        // margin around the whole drawing
const GAP_X = 76;      // between layers -- wide enough for a label on the connector
const GAP_Y = 18;      // between boxes stacked in the same layer
// How far a self-reference's loop bulges past its box. The canvas has to reserve it:
// a table with a recursive foreign key and nothing to its right -- RAFT's `employee` is
// exactly that -- otherwise has the loop clipped away at the viewBox edge, leaving two
// stubs where the whole point of the diagram was supposed to be.
const SELF_W = 44;

// Every pane the diagram is drawn into. The Sandbox has one per workspace and they
// all show the same database; the lesson pages have exactly one and never register it,
// so mount() still finds #schema on their behalf.
let hosts = [];
let cache = null;       // the last drawing's rows, so a pane added later can catch up
let lastFp = null;      // fingerprint of what is currently drawn
let lastNsps = null;    // last schema list announced, so the event only fires on change
let seq = 0;            // supersedes an in-flight sync when a newer one starts

// Boxes the student has dragged, by table name. Auto-layout places every table it has
// not been told about, so a table moved out of the way stays put across the redraws
// that follow every run, and a table created afterwards still lands somewhere sensible
// instead of on top of it.
const PLACED_KEY = 'is302.schema.placed';
const placed = new Map();
try {
  const raw = JSON.parse(localStorage.getItem(PLACED_KEY) || '{}');
  for (const k in raw) placed.set(k, raw[k]);
} catch (e) { /* blocked storage: this visit only */ }
function savePlaced() {
  try { localStorage.setItem(PLACED_KEY, JSON.stringify(Object.fromEntries(placed))); } catch (e) {}
}

/** The hand placements, for a saved workspace (sandbox.js). */
export function getPlaced() { return Object.fromEntries(placed); }
/** Restore saved placements over the current ones; the next sync redraws with them. */
export function putPlaced(obj) {
  for (const k in obj || {}) placed.set(k, obj[k]);
  savePlaced();
  lastFp = null;
}

/** Forget every hand placement and re-run the automatic layout. */
export function resetLayout() {
  placed.clear();
  savePlaced();
  lastFp = null;        // make the next sync redraw rather than fingerprint out
  lastNsps = null;      // and re-announce the schema list against the new database
}

// What the pane says when there is nothing to draw. Null means the database really is
// empty and the student can do something about it; a string means we are between a
// teardown and the catalog read that follows, and "run a CREATE TABLE" would be telling
// them to act on a database that is not up yet.
let emptyNote = null;

// What is drawn in each pane, kept so a drag can re-route connectors without asking
// Postgres anything. drawInto() fills these; the drag handlers read and rewrite one.
const views = new Map();        // host element -> { svg, lines, nodes, pos, fks, byTbl }
// host element -> the one schema it shows, or null for "everything there is". The
// Sandbox scopes each workspace's pane to the schema that workspace works in; the
// lesson pages register nothing and get the unscoped view.
const scope = new Map();

const el = (name, attrs = {}) => {
  const n = document.createElementNS(NS, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
};

function mount() {
  // A page that never registers a pane gets the single #schema it was written around.
  if (!hosts.length) {
    const solo = document.getElementById('schema');
    if (solo) hosts.push(solo);
  }
  return hosts.length;
}

/**
 * Register a pane. It is drawn from the cached rows straight away, so a workspace
 * opened between runs shows the schema immediately rather than sitting blank until
 * the student happens to run something.
 */
export function addSchemaHost(el, schema = null) {
  if (!el) return;
  scope.set(el, schema);
  if (hosts.includes(el)) { redraw(el); return; }
  hosts.push(el);
  redraw(el);
}

/** Point an already-registered pane at a different schema, and redraw it now. */
export function setHostSchema(el, schema) {
  if (!el || !hosts.includes(el)) return;
  scope.set(el, schema);
  redraw(el);
}

function redraw(el) {
  if (cache) drawInto(el, cache.cols, cache.fks);
  else drawInto(el, [], []);
}

/** Forget a pane, because the workspace holding it has been closed. */
export function removeSchemaHost(el) {
  hosts = hosts.filter(h => h !== el);
  views.delete(el);
  scope.delete(el);
}

/**
 * Empty the diagram right now, without asking Postgres. Reset destroys the database
 * synchronously, but the *first* catalog query against a freshly booted PGlite costs
 * ~1.7 s (measured) — Postgres warming up in WASM, not our two queries. Without this
 * the student would sit looking at a schema that no longer exists for most of two
 * seconds after being told the database is fresh. The syncSchema() that follows then
 * confirms it against the real catalog.
 *
 * @param note  what the pane should say meanwhile. Without one it falls back to
 *   "No tables yet -- run a CREATE TABLE", which is advice, and advice is wrong while
 *   the database is still coming up: there is nothing the student can do about it yet.
 */
export function clearSchema(note) {
  if (!mount()) return;
  emptyNote = note || null;
  seq++;                 // any introspection still in flight is now stale
  lastFp = null;
  draw([], []);
  // The editor's completions come from the same catalog read as this diagram, so an
  // empty database has to empty both — otherwise Reset leaves the editor offering
  // tables that no longer exist.
  clearPublishedSchema();
}

/**
 * Re-read the catalog and redraw if the schema moved.
 * @param db     the PGlite handle to ask (passed in, because Reset swaps it out)
 * @param alive  () => whether that handle is still the current one
 * @returns true when the drawing actually changed — i.e. the run was DDL that took.
 *   lab.js uses that to decide whether to open the schema panel unasked: a run that
 *   moved the schema is exactly the run worth showing it for, and a SELECT is
 *   exactly the run that should not shove a panel under the reader.
 */
export async function syncSchema(db, alive = () => true) {
  if (!mount() || !db) return false;
  const mine = ++seq;
  let cols, fks, nsps;
  try {
    cols = (await db.query(COLS_SQL)).rows;
    fks = (await db.query(FKS_SQL)).rows;
    nsps = (await db.query(NSPS_SQL)).rows.map(r => r.nsp);
  } catch (e) {
    // An open BEGIN; that hit an error puts the session in "current transaction is
    // aborted", and introspection itself throws. A dead worker throws too. Either
    // way: touch nothing, keep the last good drawing on screen.
    return false;
  }
  if (mine !== seq || !alive()) return false;   // superseded, or Reset swapped the db
  emptyNote = null;      // the catalog answered, so an empty schema is now a real fact
  // The schema list is announced separately from the drawing, because a schema with no
  // tables in it changes the list and nothing else -- and it is exactly the thing a
  // student has just made and wants to see acknowledged.
  const nfp = nsps.join('\u0000');
  if (nfp !== lastNsps) {
    lastNsps = nfp;
    document.dispatchEvent(new CustomEvent('schema:namespaces', { detail: { nsps } }));
  }
  // Hand the same rows to the editor's completion source. Published before the
  // fingerprint check on purpose — an unchanged schema still has to reach an editor
  // that was mounted after the last run.
  // Completions get the qualified name whatever any pane is scoped to: `trucks.truck`
  // resolves from every workspace, where a bare `truck` only resolves from one of them.
  publishSchema(cols.map(c => ({ ...c, tbl: c.nsp === 'public' ? c.tbl : c.nsp + '.' + c.tbl })));
  const fp = JSON.stringify([cols, fks]);
  if (fp === lastFp) return false;              // DML-only run, or DDL that failed
  lastFp = fp;
  draw(cols, fks);
  return true;
}

/**
 * Flash a table header or a column row, once. This is the diagram's half of the
 * click feedback: the student clicked a thing, and the thing acknowledges it before
 * the consequence appears somewhere else on the page.
 */
export function flashSchema(table, column) {
  const sel = column
    ? `[data-table="${CSS.escape(table)}"][data-col="${CSS.escape(column)}"]`
    : `[data-table="${CSS.escape(table)}"][data-head="1"]`;
  for (const h of hosts) {
    const g = h.querySelector(sel);
    if (!g) continue;
    g.classList.remove('sflash');
    void g.getBBox();               // reflow, so re-clicking the same target re-runs it
    g.classList.add('sflash');
    setTimeout(() => g.classList.remove('sflash'), 700);
  }
}

// Layers: a table sits one column to the right of the furthest table it points at, so
// parents are left of their children and an FK connector always runs left-to-right.
// Depth-first with a seen-set, because a self-reference (employee -> employee) and a
// cycle between two tables are both legal and must not recurse forever.
function layerOf(t, parents, memo, seen = new Set()) {
  if (memo.has(t)) return memo.get(t);
  if (seen.has(t)) return 0;
  seen.add(t);
  let d = 0;
  for (const p of parents.get(t) || []) {
    if (p !== t) d = Math.max(d, layerOf(p, parents, memo, seen) + 1);
  }
  seen.delete(t);
  memo.set(t, d);
  return d;
}

function draw(cols, fks) {
  cache = { cols, fks };
  for (const h of hosts) drawInto(h, cols, fks);
}

// The drawing, for one pane. `host` is a parameter now rather than the module's single
// element, which is the whole of what made this file single-pane.
function drawInto(host, allCols, allFks) {
  // A scoped pane shows one schema and names its tables bare, because that is what the
  // workspace's search_path makes them: in the `trucks` workspace the table is `truck`,
  // and a click that built `trucks.truck` would be needlessly qualified. An unscoped
  // pane shows everything and has to qualify, or two schemas' `employee` collide.
  const only = scope.get(host) || null;
  const nameOf = (nsp, tbl) => only ? tbl : (nsp === 'public' ? tbl : nsp + '.' + tbl);
  const cols = (only ? allCols.filter(c => c.nsp === only) : allCols)
    .map(c => ({ ...c, tbl: nameOf(c.nsp, c.tbl) }));
  const fks = (only ? allFks.filter(f => f.src_nsp === only && f.tgt_nsp === only) : allFks)
    .map(f => ({ ...f, src_tbl: nameOf(f.src_nsp, f.src_tbl),
                       tgt_tbl: nameOf(f.tgt_nsp, f.tgt_tbl) }));

  host.textContent = '';
  if (!cols.length) {
    const p = document.createElement('p');
    p.className = 'sempty';
    p.textContent = emptyNote || 'No tables yet — run a CREATE TABLE.';
    host.append(p);
    return;
  }

  const byTbl = new Map();
  for (const c of cols) {
    if (!byTbl.has(c.tbl)) byTbl.set(c.tbl, []);
    byTbl.get(c.tbl).push(c);
  }

  // src table.column -> "references tgt(cols)", for the FK marker on that column.
  const fkRef = new Map();
  const parents = new Map();
  for (const f of fks) {
    const ref = `${f.tgt_tbl}(${(f.tgt_cols || []).join(', ')})`;
    for (const c of f.src_cols || []) fkRef.set(f.src_tbl + '.' + c, ref);
    if (!parents.has(f.src_tbl)) parents.set(f.src_tbl, []);
    parents.get(f.src_tbl).push(f.tgt_tbl);
  }

  const memo = new Map();
  const names = [...byTbl.keys()].sort();
  const depth = new Map(names.map(t => [t, layerOf(t, parents, memo)]));

  // Pull every table as far right as its children allow. Depth alone puts a table one
  // column right of its furthest parent, which is correct but leaves a table whose only
  // child is three columns away sitting at the far left -- and its connector then runs
  // behind the boxes in between, where boxes paint over connectors. Sliding it to
  // (nearest child - 1) keeps every link one column long and visible.
  const kids = new Map();
  for (const [child, ps] of parents) for (const p of ps) {
    if (p === child) continue;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(child);
  }
  for (const t of names) {
    const cs = kids.get(t);
    if (!cs || !cs.length) continue;
    const nearest = Math.min(...cs.map(c => depth.get(c)));
    if (nearest - 1 > depth.get(t)) depth.set(t, nearest - 1);
  }

  const layers = new Map();
  for (const t of names) {
    const d = depth.get(t);
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(t);
  }

  // Place. Each layer is a column; boxes stack down it in name order -- except the
  // ones the student has dragged, which keep the spot they were put in.
  const pos = new Map();
  let x = PAD, width = PAD;
  for (const d of [...layers.keys()].sort((a, b) => a - b)) {
    let y = PAD, used = false;
    for (const t of layers.get(d)) {
      const h = HEAD_H + byTbl.get(t).length * ROW_H;
      const at = placed.get(t);
      pos.set(t, at ? { x: at.x, y: at.y, w: NODE_W, h } : { x, y, w: NODE_W, h });
      if (!at) { y += h + GAP_Y; used = true; }   // only auto-placed boxes consume it
    }
    // A layer whose every table has been dragged away reserves no column, or dragging
    // one box out of the leftmost layer would leave the drawing with a blank gutter.
    if (used) { x += NODE_W + GAP_X; width = x; }
  }
  if (width === PAD) width = PAD + NODE_W + GAP_X;   // every box hand-placed
  const height = Math.max(...[...pos.values()].map(p => p.y + p.h)) + PAD;

  // A dragged box can sit right of every auto-placed column, so the canvas is measured
  // from what is actually on it, not from the column count alone -- plus room for any
  // self-reference's loop, which hangs off the right edge of its box.
  const loops = new Set(fks.filter(f => f.src_tbl === f.tgt_tbl).map(f => f.src_tbl));
  const vbW = Math.max(width - GAP_X + PAD,
                       ...[...pos.entries()].map(([t, p]) =>
                         p.x + p.w + (loops.has(t) ? SELF_W + 24 : 0) + PAD));
  // The drawing renders at its own size (1 viewBox unit = 1 CSS px) rather than
  // stretching to the pane, which is what made a three-table schema fill a 1400px
  // column at 1.45x. Zoom is the pane's job (CSS `zoom`, see sandbox.js), not the
  // drawing's -- an SVG scaled that way stays crisp and the pane still scrolls.
  host.style.setProperty('--serd-w', vbW + 'px');
  const svg = el('svg', {
    class: 'serd',
    viewBox: `0 0 ${vbW} ${height}`,
    role: 'group',
    'aria-label': 'Schema diagram. Choose a table name to add it to the query, or a column to select it.'
  });

  // Connectors first, so a box always paints over a line rather than under it.
  const lines = el('g', { class: 'serd-links' });
  svg.append(lines);
  const nodes = new Map();
  for (const t of names) {
    const g = node(t, byTbl.get(t), pos.get(t), fkRef);
    nodes.set(t, g);
    svg.append(g);
  }
  host.append(svg);

  const view = { host, svg, lines, nodes, pos, fks, byTbl };
  views.set(host, view);
  route(view);
}

/** (Re)draw one pane's connectors from its current positions. Cheap: a few dozen paths. */
function route(view) {
  if (!view) return;
  view.lines.textContent = '';
  const slots = new Map();      // where labels already sit, so two never share a spot
  for (const f of view.fks) {
    const a = view.pos.get(f.src_tbl), b = view.pos.get(f.tgt_tbl);
    if (!a || !b) continue;
    view.lines.append(link(a, b, f, view.byTbl, slots));
  }
}

// ---------------------------------------------------------------------------
// Dragging a table.
//
// The boxes are also buttons -- the header adds its table to the query, a row adds its
// column -- so a press only becomes a drag once the pointer has actually moved. Under
// DRAG_SLOP it stays a click and the query builder gets it; past that the box follows
// the pointer and the click that ends the drag is swallowed (capture listener below).
const DRAG_SLOP = 4;
let drag = null;

function onDown(e) {
  if (e.button !== 0) return;
  const g = e.target.closest && e.target.closest('.serd-node');
  if (!g) return;
  // Which pane was grabbed: several can be showing this same table at once.
  const view = views.get(hosts.find(h => h.contains(g)));
  if (!view) return;
  const name = g.dataset.node;
  const p = view.pos.get(name);
  if (!p) return;
  // viewBox units per CSS px: the pane can be zoomed, and the pointer moves in px.
  const r = view.svg.getBoundingClientRect();
  const vbw = parseFloat(view.svg.getAttribute('viewBox').split(' ')[2]);
  drag = { view, g, name, p, scale: r.width ? vbw / r.width : 1,
           x0: e.clientX, y0: e.clientY, ox: p.x, oy: p.y, moved: false };
}

function onMove(e) {
  if (!drag) return;
  const dx = (e.clientX - drag.x0) * drag.scale;
  const dy = (e.clientY - drag.y0) * drag.scale;
  if (!drag.moved) {
    if (Math.abs(dx) < DRAG_SLOP && Math.abs(dy) < DRAG_SLOP) return;
    drag.moved = true;
    drag.g.classList.add('sdragging');
    if (drag.g.setPointerCapture && e.pointerId != null) {
      try { drag.g.setPointerCapture(e.pointerId); } catch (err) { /* not captureable */ }
    }
  }
  e.preventDefault();
  drag.p.x = Math.max(0, Math.round(drag.ox + dx));
  drag.p.y = Math.max(0, Math.round(drag.oy + dy));
  drag.g.setAttribute('transform', 'translate(' + drag.p.x + ' ' + drag.p.y + ')');
  // Grow the canvas as the box goes, not only on release: the svg clips at its viewBox,
  // so a box (and its connectors) dragged past the right edge vanished mid-drag and
  // reappeared on drop. Growing can rescale a drawing that is shrunk to fit its pane,
  // so the px-to-viewBox scale is re-read and the drag re-anchored where it stands.
  if (grow(drag.view)) {
    const r = drag.view.svg.getBoundingClientRect();
    const vbw = parseFloat(drag.view.svg.getAttribute('viewBox').split(' ')[2]);
    if (r.width) {
      drag.scale = vbw / r.width;
      drag.x0 = e.clientX - (drag.p.x - drag.ox) / drag.scale;
      drag.y0 = e.clientY - (drag.p.y - drag.oy) / drag.scale;
    }
  }
  route(drag.view);
}

function onUp() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.moved) return;
  d.g.classList.remove('sdragging');
  d.g.classList.add('sdragged');      // swallow the click this release is about to fire
  placed.set(d.name, { x: d.p.x, y: d.p.y });
  savePlaced();
  grow(d.view);
  // The other panes show the same database, so they show the same layout. Redraw them
  // rather than leaving one table sitting in two different places across the page.
  if (cache) for (const h of hosts) if (h !== d.view.host) drawInto(h, cache.cols, cache.fks);
}

// A box dragged past the edge needs more canvas, or the pane simply clips it.
function grow(view) {
  if (!view) return;
  const vb = view.svg.getAttribute('viewBox').split(' ').map(Number);
  const loops = new Set(view.fks.filter(f => f.src_tbl === f.tgt_tbl).map(f => f.src_tbl));
  const w = Math.max(vb[2], ...[...view.pos.entries()].map(([t, p]) =>
    p.x + p.w + (loops.has(t) ? SELF_W + 24 : 0) + PAD));
  const h = Math.max(vb[3], ...[...view.pos.values()].map(p => p.y + p.h + PAD));
  if (w !== vb[2] || h !== vb[3]) {
    view.svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    view.host.style.setProperty('--serd-w', w + 'px');
    return true;
  }
  return false;
}

// One connector, with UML multiplicity at both ends. Parent end reads 1..1 when the
// child's FK column is NOT NULL and 0..1 when it is nullable — a nullable FK is
// exactly an optional parent. Child end is 0..* because a plain FK constrains nothing
// about how many children a parent may have; the catalog cannot tell us more.
// Where a connector meets a box: the row of the column it is about, not the middle of
// the box. The middle is where this started, and on a tall table it pointed at whatever
// attribute happened to sit halfway down -- the reader had to work out which column the
// key actually was. Falls back to the middle only when the column cannot be found,
// which happens when the table at the far end is not on this pane.
function rowY(p, cols, name) {
  const i = cols ? cols.findIndex(c => c.col === name) : -1;
  return i < 0 ? p.y + p.h / 2 : p.y + HEAD_H + i * ROW_H + ROW_H / 2;
}

// Two connectors can end on the same row of the same box -- two foreign keys pointing at
// one primary key, say -- and their multiplicities used to print on the same pixels.
// Each label claims its spot; a spot already taken sends the next label below the line,
// then above again one step out, and so on.
const LABEL_DY = [-4, 12, -16, 24, -28, 36];
function mult(slots, x, y, s) {
  const key = Math.round(x) + ',' + Math.round(y);
  const k = slots.get(key) || 0;
  slots.set(key, k + 1);
  return text(x, y + LABEL_DY[Math.min(k, LABEL_DY.length - 1)], s, 'serd-mult');
}

function link(a, b, f, byTbl, slots = new Map()) {
  const g = el('g', { class: 'serd-link' });
  const childIsRight = a.x > b.x;
  const x1 = childIsRight ? a.x : a.x + a.w;          // leave the child box
  const x2 = childIsRight ? b.x + b.w : b.x;          // arrive at the parent box
  const y1 = rowY(a, byTbl.get(f.src_tbl), (f.src_cols || [])[0]);
  const y2 = rowY(b, byTbl.get(f.tgt_tbl), (f.tgt_cols || [])[0]);
  const mid = (x1 + x2) / 2;

  if (a === b) {
    // Self-reference: a loop out of the right edge and back, since both ends are
    // the same box and a straight line would be invisible inside it. Both ends get a
    // multiplicity, as on any other connector -- on a recursive association the
    // interesting half is usually the mandatory one, and one label cannot say it.
    // Out of the foreign key's row and back into the key it references -- on a
    // recursive association those are two different rows of the same box, and joining
    // them is the whole picture.
    const rx = a.x + a.w;
    const bulge = rx + SELF_W;
    g.append(el('path', { class: 'serd-line', d:
      `M ${rx} ${y1} C ${bulge} ${y1}, ${bulge} ${y2}, ${rx} ${y2}` }));
    g.append(mult(slots, rx + 18, y1 - 2, '0..*'));
    g.append(mult(slots, rx + 18, y2 - 2, f.src_nn === false ? '0..1' : '1..1'));
  } else {
    g.append(el('path', { class: 'serd-line', d:
      `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}` }));
    // Clear of the box and hugging its OWN line: now that a connector lands on its
    // key's row rather than the middle of the box, two keys one row apart put their
    // labels one row apart too, and a label floating 7px up sat in the neighbour's row.
    const near = childIsRight ? -1 : 1;
    g.append(mult(slots, x1 + near * 22, y1, '0..*'));
    g.append(mult(slots, x2 - near * 22, y2, f.src_nn === false ? '0..1' : '1..1'));
  }

  const cols = (f.src_cols || []).join(', ');
  const title = el('title');
  title.textContent = `${f.src_tbl}.${cols} references ${f.tgt_tbl}.${(f.tgt_cols || []).join(', ')}`;
  g.append(title);
  return g;
}

function text(x, y, s, cls) {
  const t = el('text', { x, y, class: cls });
  t.textContent = s;
  return t;
}

// One table. The header and every row are buttons: the header adds the table to FROM,
// a row adds that column to SELECT. The click is announced as a DOM event on the host
// rather than handled here, so the lesson pages -- which have no editor to build a
// query in -- get the same drawing with no behaviour attached.
function node(name, columns, p, fkRef) {
  const g = el('g', { class: 'serd-node', 'data-node': name, transform: `translate(${p.x} ${p.y})` });
  g.append(el('rect', { class: 'serd-box', width: p.w, height: p.h, rx: 8 }));

  const head = el('g', {
    class: 'serd-head', 'data-table': name, 'data-head': '1',
    role: 'button', tabindex: '0', 'aria-label': `Add table ${name} to the query`
  });
  head.append(el('rect', { class: 'serd-head-bg', width: p.w, height: HEAD_H, rx: 8 }));
  head.append(el('rect', { class: 'serd-head-bg', y: HEAD_H - 8, width: p.w, height: 8 }));
  head.append(text(12, 22, name, 'serd-title'));
  g.append(head);

  columns.forEach((c, i) => {
    const y = HEAD_H + i * ROW_H;
    const ref = fkRef.get(name + '.' + c.col);
    const marks = [c.pk ? 'PK' : '', ref ? 'FK' : '', c.uq ? 'U' : '', (c.nn && !c.pk) ? '*' : '']
      .filter(Boolean).join(' ');
    const row = el('g', {
      class: 'serd-row', 'data-table': name, 'data-col': c.col,
      role: 'button', tabindex: '0',
      'aria-label': `Add column ${c.col} of ${name} to the query`
        + (c.pk ? ', primary key' : '') + (ref ? ', foreign key referencing ' + ref : '')
    });
    row.append(el('rect', { class: 'serd-row-hit', y, width: p.w, height: ROW_H }));
    row.append(text(12, y + 15, c.col, 'serd-col' + (c.pk ? ' pk' : ref ? ' fk' : '')));
    row.append(text(p.w - 12, y + 15, marks ? `${typeLabel(c.typ)}  ${marks}` : typeLabel(c.typ), 'serd-type'));
    const ttl = el('title');
    ttl.textContent = ref ? `${c.col} — foreign key, references ${ref}` : `${c.col} ${typeLabel(c.typ)}`;
    row.append(ttl);
    g.append(row);
  });
  return g;
}

// One delegated listener for the whole diagram, attached once. Pointer and keyboard
// both land here; the page decides what a pick means.
function onPick(e) {
  const t = e.type === 'keydown';
  if (t && e.key !== 'Enter' && e.key !== ' ') return;
  const hit = e.target.closest('[data-table]');
  if (!hit) return;
  // Dispatched on the pane that was clicked, not on "the" pane: the workspace holding
  // it is the one whose editor the picked column belongs in.
  const h = hosts.find(x => x.contains(hit));
  if (!h) return;
  if (t) e.preventDefault();
  const table = hit.getAttribute('data-table');
  const column = hit.getAttribute('data-col') || null;
  h.dispatchEvent(new CustomEvent('schema:pick', { detail: { table, column }, bubbles: true }));
}
document.addEventListener('click', onPick);
document.addEventListener('keydown', onPick);

document.addEventListener('pointerdown', onDown);
document.addEventListener('pointermove', onMove);
document.addEventListener('pointerup', onUp);
document.addEventListener('pointercancel', onUp);
// Capture phase, so the click that ends a drag never reaches onPick above and quietly
// appends a table the student was only moving out of the way.
document.addEventListener('click', e => {
  const g = e.target.closest && e.target.closest('.sdragged');
  if (!g) return;
  g.classList.remove('sdragged');
  e.stopPropagation();
  e.preventDefault();
}, true);
