// The quiz grader. Page-independent and DOM-free on purpose: the quiz page runs it
// for instant feedback, and the same file runs under Node against the same PGlite to
// re-grade saved answers, so the score a student sees and the score that counts come
// from one piece of code.
//
// The author writes only a reference answer. Grading is a comparison against it, never
// a list of hand-written rules:
//
//   select  run both on the seed data AND on each variant (rows added or changed), and
//           compare the result rows. The variants are what catch a query that matches by
//           luck — a hardcoded name, >= where > was meant — which one dataset never can.
//   ddl     run both into empty schemas and compare what the catalog says was built
//           (columns, types, NOT NULL, keys, foreign keys), then run the probe inserts
//           against both and compare which ones Postgres accepted.
//
// JSONB questions are select questions; nothing about them needs a different path.
//
// Every run happens in two throwaway schemas, qref and qstu, so the reference and the
// student never share state and neither leaks into the next question.

const norm = v => v === null || v === undefined ? null
  : v instanceof Date ? v.toISOString()
  : typeof v === 'object' ? JSON.stringify(v)
  : String(v);

async function fresh(db, schema, setup) {
  await db.exec(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}; SET search_path TO ${schema};`);
  if (setup) await db.exec(setup);
}

// --- Method checks and partial credit (q.methods) ------------------------------------------
// A question may name the technique it asks for: q.methods = { require: [[...], ...], forbid: [...] },
// where each require entry is a list of features any one of which satisfies it. Features are
// read from the SQL's keywords after comments, strings and quoted names are removed. The words
// tested here are reserved in Postgres, so an unquoted table or column cannot be named one.
// Scoped checks below also recognize table aliases and qualified outer references.
export const FEATURES = {
  subquery: 'a subquery',
  'in-subquery': 'in with a subquery',
  'not-in-subquery': 'not in with a subquery',
  cte: 'a CTE (with)',
  'derived-table': 'a subquery in from',
  join: 'a join',
  exists: 'exists',
  'where-subquery': 'a subquery in WHERE',
  'non-where-subquery': 'a subquery outside WHERE',
  'table-alias': 'a table alias',
  'correlated-subquery': 'a correlated subquery in WHERE',
  'multiple-statements': 'multiple SQL statements',
  substr: 'the SUBSTR() function'
};

// Comments, string literals and quoted names, matched in ONE left-to-right pass the way
// Postgres reads them, so a '--' inside a string or a quote inside a comment cannot hide
// what follows. A plain '...' has no backslash escapes (standard_conforming_strings); only
// E'...' does. $tag$ opens a dollar quote only where a name cannot continue (x$$ is a name).
const LITERAL = String.raw`--[^\n]*|\/\*[\s\S]*?\*\/|(?<![\p{L}\p{N}_$])\$([\p{L}_][\p{L}\p{N}_]*)?\$[\s\S]*?\$\1\$|(?<![\p{L}\p{N}_$])[eE]'(?:[^'\\]|''|\\[\s\S])*'|'(?:[^']|'')*'|"(?:[^"]|"")*"`;
const IDENT = String.raw`[\p{L}_][\p{L}\p{N}_$]*`;
const stripLiterals = sql => String(sql || '').replace(new RegExp(LITERAL, 'gu'),
  m => /^(--|\/\*)/.test(m) ? ' ' : m.startsWith('"') ? ' name ' : ' str ');

export function sqlTokens(sql) {
  const s = stripLiterals(sql);
  return (s.match(new RegExp(IDENT + '|[()]', 'gu')) || []).map(t => t.toLowerCase());
}

export function sqlFeatures(sql) {
  const t = sqlTokens(sql), f = new Set();
  const opensQuery = i => t[i] === '(' && (t[i + 1] === 'select' || t[i + 1] === 'with');
  for (let i = 0; i < t.length; i++) {
    // A CTE's own body, name as (select ...), is not a subquery.
    if (opensQuery(i) && t[i - 1] !== 'as' && t[i - 1] !== 'materialized') f.add('subquery');
    if (t[i] === 'in' && opensQuery(i + 1)) f.add(t[i - 1] === 'not' ? 'not-in-subquery' : 'in-subquery');
    if ((t[i] === 'from' || t[i] === 'join' || t[i] === 'lateral') && opensQuery(i + 1)) f.add('derived-table');
    if (t[i] === 'join') f.add('join');
    if (t[i] === 'exists') f.add('exists');
    if ((t[i] === 'substr' || t[i] === 'substring') && t[i + 1] === '(') f.add('substr');
    if (t[i] === 'with') {
      // with [recursive] name [(cols)] as [not] [materialized] (   -- not "with time zone"
      let j = i + 1;
      if (t[j] === 'recursive') j++;
      if (!/^[a-z_]/.test(t[j] || '')) continue;
      j++;
      if (t[j] === '(') { while (j < t.length && t[j] !== ')') j++; j++; }
      if (t[j] === 'as') f.add('cte');
    }
  }
  for (const feature of scopedFeatures(sql)) f.add(feature);
  return f;
}

// A small scope walk, not a SQL validator (Postgres validates the query first).
// Keep dots, commas and quoted identifiers; discard comments/string literals as
// single tokens so text inside them cannot masquerade as a method. Correlation
// requires a qualified reference bound in an enclosing query, not a local alias
// with the same name. This covers EXISTS and scalar WHERE subqueries alike.
function scopedFeatures(sql) {
  const raw = String(sql).match(new RegExp(LITERAL + '|' + IDENT + String.raw`|[().,;]|\S`, 'gu')) || [];
  const t = raw.filter(x => !/^(--|\/\*)/.test(x)).map(x =>
    /^(?:[eE]?'|\$)/.test(x) ? '#literal'
      : x.startsWith('"') ? x.slice(1, -1).replace(/""/g, '"') : x.toLowerCase());
  const f = new Set(), scopes = [];
  if (t.some((v, i) => v === ';' && t.slice(i + 1).some(x => x !== ';'))) f.add('multiple-statements');
  const root = { parent: null, names: new Set(), tokens: [], where: false };
  scopes.push(root);
  const pairs = new Map(), stack = [];
  t.forEach((v, i) => { if (v === '(') stack.push(i); else if (v === ')') pairs.set(stack.pop(), i); });
  const clauses = new Set(['select', 'from', 'where', 'having', 'group', 'order', 'limit', 'offset', 'union', 'except', 'intersect', 'returning']);
  function walk(lo, hi, scope, depth = 0, clause = '') {
    for (let i = lo; i < hi; i++) {
      const v = t[i];
      if (v === '(' && pairs.has(i)) {
        const end = pairs.get(i);
        if (t[i + 1] === 'select' || t[i + 1] === 'with') {
          const child = { parent: scope, names: new Set(), tokens: [], where: clause === 'where' };
          scopes.push(child);
          f.add(child.where ? 'where-subquery' : 'non-where-subquery');
          walk(i + 1, end, child);
          scope.tokens.push({ v: '#query', depth });
        } else walk(i + 1, end, scope, depth + 1, clause);
        i = end;
      } else {
        if (clauses.has(v)) clause = v;
        scope.tokens.push({ v, depth });
      }
    }
  }
  walk(0, t.length, root);
  const stops = new Set([...clauses, 'join', 'inner', 'left', 'right', 'full', 'cross', 'natural', 'on', 'using', 'outer', 'as', 'fetch', 'for', 'window', 'tablesample']);
  for (const s of scopes) {
    const a = s.tokens;
    let fromDepth = -1;
    for (let i = 0; i < a.length; i++) {
      const { v, depth } = a[i];
      // FROM inside parentheses is EXTRACT(year FROM d) or SUBSTRING(s FROM 1): not a FROM clause.
      if (v === 'from' && depth > 0) continue;
      if (clauses.has(v) && v !== 'from' && depth === fromDepth) fromDepth = -1;
      const comma = v === ',' && depth === fromDepth;
      if (v !== 'from' && v !== 'join' && !comma) continue;
      if (v === 'from') fromDepth = depth;
      if (comma) f.add('join'); // implicit comma join
      let j = i + 1;
      if (a[j]?.v === 'only' || a[j]?.v === 'lateral') j++;
      let name = a[j]?.v;
      if (!name || stops.has(name)) continue;
      while (a[j + 1]?.v === '.') { j += 2; name = a[j]?.v; }
      j++;
      const explicit = a[j]?.v === 'as';
      if (explicit) j++;
      const alias = a[j]?.v;
      if (alias && a[j].depth === depth && /^[\p{L}_]/u.test(alias) && !stops.has(alias)) {
        f.add('table-alias');
        s.names.add(alias);
      } else if (name !== '#query') s.names.add(name);
    }
  }
  for (const s of scopes.filter(s => s.where)) {
    for (let i = 0; i < s.tokens.length - 2; i++) {
      const name = s.tokens[i].v;
      if (s.tokens[i + 1].v !== '.' || s.names.has(name)) continue;
      for (let p = s.parent; p; p = p.parent) {
        if (p.names.has(name)) { f.add('correlated-subquery'); break; }
      }
    }
  }
  return f;
}

export function methodCheck(sql, methods) {
  const f = sqlFeatures(sql);
  const missing = (methods.require || []).filter(any => !any.some(x => f.has(x)));
  const used = (methods.forbid || []).filter(x => f.has(x));
  const said = list => list.map(x => FEATURES[x] || x).join(' or ');
  const bits = [];
  if (missing.length) bits.push('this question asks for ' + missing.map(said).join(' and '));
  if (used.length) bits.push('this question does not allow ' + said(used));
  return { ok: !missing.length && !used.length, message: bits.join('; ') };
}

// Credit for one run (Nathan, 2026-10-24: partial credit for wrong answers that still do
// something right). A run that matches the target's result earns CREDIT.result, and the
// rest when it also uses the asked-for method. A run with a different result earns credit
// only for using the asked-for method, more when its shape (columns and row count) matches,
// and nothing when its result is the starter's own.
export const CREDIT = { full: 1, result: 0.6, method: 0.2, shape: 0.4 };

export function runCredit({ match, methodOk, sameAsStarter, shape }) {
  if (match) return methodOk ? CREDIT.full : CREDIT.result;
  if (!methodOk || sameAsStarter) return 0;
  return shape ? CREDIT.shape : CREDIT.method;
}

// Two lists of result sets (db.exec with rowMode 'array'): same number of sets, and each
// with the same column count and the same rows, duplicates kept, order ignored.
export function sameResults(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  const sig = r => JSON.stringify([r.fields ? r.fields.length : 0, (r.rows || []).map(x => JSON.stringify(x.map(norm))).sort()]);
  return a.every((r, i) => sig(r) === sig(b[i]));
}

export function sameShape(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((r, i) => (r.fields || []).length === (b[i].fields || []).length
    && (r.rows || []).length === (b[i].rows || []).length);
}

async function gradeWithMethods(db, q, sql) {
  if (TXN.test(sql)) return { ok: false, credit: 0, feedback: 'Leave out BEGIN, COMMIT and ROLLBACK here.' };
  const ref = await runTx(db, q.schema, '', q.answer, true);
  if (ref.err) throw new Error(`Reference answer for ${q.id} failed: ${ref.err}`);
  const stu = await runTx(db, q.schema, '', sql, true);
  if (stu.err) return { ok: false, credit: 0, feedback: `Error: ${stu.err}` };
  const starter = q.starter ? await runTx(db, q.schema, '', q.starter, true) : null;
  const m = methodCheck(sql, q.methods);
  const match = sameResults(ref.res, stu.res);
  const credit = runCredit({
    match, methodOk: m.ok,
    sameAsStarter: Boolean(starter && !starter.err && sameResults(starter.res, stu.res)),
    shape: sameShape(ref.res, stu.res)
  });
  const pct = Math.round(credit * 100) + '% credit';
  const feedback = credit === 1 ? ''
    : match ? `Right result, but ${m.message}. ${pct}.`
    : credit ? `Not the target result yet. ${pct} for using the asked-for method.`
    : m.ok ? 'Not the target result yet.' : `Not the target result yet, and ${m.message}.`;
  return { ok: credit === 1, credit, feedback };
}

// Last statement that returned a result set, as arrays. rowMode 'array' because two
// columns with the same name would collapse into one key of a row object.
async function lastResult(db, sql, fullResults = false) {
  const rs = await db.exec(sql, { rowMode: 'array' });
  if (fullResults) return rs;
  for (let i = rs.length - 1; i >= 0; i--)
    if (rs[i].fields && rs[i].fields.length) return rs[i];
  return null;
}

async function run(db, schema, setup, sql, fullResults = false) {
  await fresh(db, schema, setup);
  try { return { res: await lastResult(db, sql, fullResults) }; }
  catch (e) { return { err: e.message }; }
}

const ordered = sql => /\border\s+by\b/i.test(sql);

// ponytail: tie-blind — an ORDER BY whose key ties in the data would fail a correct
// answer. Authors keep sort keys unique in the seed and every variant.
function compareRows(ref, stu, keepOrder) {
  if (!stu) return 'It runs but returns no result.';
  const rf = ref.fields.length, sf = stu.fields.length;
  if (rf !== sf) return `${sf} column${sf === 1 ? '' : 's'} returned; ${rf} expected.`;
  // PGlite parses json/jsonb, so a JSON string "C-1" and the text C-1 normalize alike.
  // Stress test 2026-11-03: doc -> 'clientId' passed for "the clientId value as text".
  const isJson = f => f.dataTypeID === 114 || f.dataTypeID === 3802;
  const k = ref.fields.findIndex((f, i) => isJson(f) !== isJson(stu.fields[i]));
  if (k >= 0) return `Column ${k + 1} is ${isJson(stu.fields[k]) ? 'JSON' : 'not JSON'}; ${isJson(ref.fields[k]) ? 'JSON' : 'text'} expected.`;
  const a = ref.rows.map(r => JSON.stringify(r.map(norm)));
  const b = stu.rows.map(r => JSON.stringify(r.map(norm)));
  const count = m => m.reduce((o, k) => (o[k] = (o[k] || 0) + 1, o), {});
  const ca = count(a), cb = count(b);
  const missing = a.filter(k => !cb[k] || cb[k]-- <= 0).length;
  const extra = b.filter(k => !ca[k] || ca[k]-- <= 0).length;
  if (missing || extra) {
    const bits = [];
    if (missing) bits.push(`${missing} row${missing === 1 ? '' : 's'} missing`);
    if (extra) bits.push(`${extra} extra row${extra === 1 ? '' : 's'}`);
    return bits.join(', ') + '.';
  }
  if (keepOrder && a.join() !== b.join()) return 'Right rows, wrong order.';
  return null;
}

// A question with no setup runs on data already loaded, in q.schema (a page with DATA,
// too big to rebuild per check). Each run is one transaction, rolled back, so a variant's
// extra rows and anything the student's SQL changes are gone before the next run.
async function runTx(db, nsp, extra, sql, fullResults = false) {
  await db.exec(`SET search_path TO ${nsp || 'public'}; BEGIN;`);
  try {
    if (extra) await db.exec(extra);
    const res = await lastResult(db, sql, fullResults);
    // Backstop for the TXN check: SQL that ended this transaction anyway may have committed
    // changes, so the run cannot count. SAVEPOINT fails outside a transaction.
    try { await db.exec('SAVEPOINT quizgrade_still_in_tx'); }
    catch (e) { return { err: 'Leave out BEGIN, COMMIT and ROLLBACK here.' }; }
    return { res };
  } catch (e) { return { err: e.message }; }
  finally { await db.exec('ROLLBACK').catch(() => {}); }
}

// A COMMIT in the student's SQL would end runTx's transaction early and leave their
// changes in the shared data for every later run.
const TXN_WORDS = /(^|;)\s*(begin|commit|rollback|end|abort|start\s+transaction|savepoint|release|prepare\s+transaction)\b/i;
// Tested on the SQL with comments and literals blanked: /*x*/ COMMIT once slipped past.
const TXN = { test: sql => TXN_WORDS.test(stripLiterals(sql)) };

async function gradeSelect(db, q, sql) {
  const shared = q.setup == null;
  if (q.methods && shared && !q.variants?.length) return gradeWithMethods(db, q, sql);
  if (shared && TXN.test(sql)) return { ok: false, feedback: 'Leave out BEGIN, COMMIT and ROLLBACK here.' };
  const trials = [{ label: 'the sample data', extra: '' }, ...(q.variants || [])];
  for (const t of trials) {
    const setup = q.setup + '\n' + t.extra;
    const ref = shared ? await runTx(db, q.schema, t.extra, q.answer, q.fullResults) : await run(db, 'qref', setup, q.answer, q.fullResults);
    if (ref.err) throw new Error(`Reference answer for ${q.id} failed: ${ref.err}`);
    const stu = shared ? await runTx(db, q.schema, t.extra, sql, q.fullResults) : await run(db, 'qstu', setup, sql, q.fullResults);
    if (stu.err) return { ok: false, feedback: `Error: ${stu.err}` };
    // Lessons can check every statement and accept any row order, like lab.js.
    const diff = q.fullResults
      ? (ref.res.length !== stu.res.length ? 'Return the expected number of results.'
        : ref.res.map((r, i) => compareRows(r, stu.res[i], !q.unordered && ordered(q.answer))).find(Boolean))
      : compareRows(ref.res, stu.res, ordered(q.answer));
    if (diff) return {
      ok: false,
      feedback: t.label === 'the sample data' ? diff
        : `Right on the sample data, wrong on hidden data (${t.label}): ${diff[0].toLowerCase() + diff.slice(1)}`
    };
  }
  // Method-constrained questions with variants must pass BOTH checks. Do not
  // short-circuit to the single-dataset partial-credit path above.
  if (q.methods) {
    const m = methodCheck(sql, q.methods);
    if (!m.ok) return { ok: false, credit: CREDIT.result, feedback: `Right result, but ${m.message}. 60% credit.` };
  }
  return { ok: true, feedback: trials.length > 1 ? `Also right on ${trials.length - 1} hidden version${trials.length > 2 ? 's' : ''} of the data.` : '' };
}

// What was built, one line per fact, so two schemas compare as two sets of strings and
// the difference reads as a sentence. Constraint names are left out: they are the
// student's to choose.
async function catalog(db, schema) {
  const s = `'${schema}'`;
  const cols = await db.query(`
    SELECT c.relname AS t, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS nn
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ${s} AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped`);
  const cons = await db.query(`
    SELECT c.relname AS t, k.contype AS kind,
           (SELECT string_agg(attname, ', ' ORDER BY attname) FROM pg_attribute WHERE attrelid = k.conrelid AND attnum = ANY(k.conkey)) AS cols,
           f.relname AS ref
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_class f ON f.oid = k.confrelid
     WHERE n.nspname = ${s} AND k.contype IN ('p', 'f', 'u')`);
  const kind = { p: 'primary key', f: 'foreign key', u: 'unique constraint' };
  return new Set([
    ...cols.rows.map(r => `${r.t}.${r.col} is ${r.type}${r.nn ? ', NOT NULL' : ''}`),
    ...cons.rows.map(r => `${r.t} has a ${kind[r.kind]} on (${r.cols})${r.ref ? ` referencing ${r.ref}` : ''}`)
  ]);
}

// Inside a transaction the caller rolls back, so an accepted probe leaves nothing behind.
async function accepted(db, sql) {
  try { await db.exec(sql); return true; } catch (e) { return false; }
}

async function gradeDdl(db, q, sql) {
  const ref = await run(db, 'qref', q.setup, q.answer);
  if (ref.err) throw new Error(`Reference answer for ${q.id} failed: ${ref.err}`);
  const want = await catalog(db, 'qref');
  const stu = await run(db, 'qstu', q.setup, sql);
  if (stu.err) return { ok: false, feedback: `Error: ${stu.err}` };
  const got = await catalog(db, 'qstu');
  const missing = [...want].filter(x => !got.has(x));
  const extra = [...got].filter(x => !want.has(x));
  if (missing.length || extra.length) {
    const lines = [];
    // Only what is missing names the reference — it is the spec restated, not the answer.
    if (missing.length) lines.push('Missing: ' + missing.join('; ') + '.');
    if (extra.length) lines.push('Not asked for: ' + extra.join('; ') + '.');
    return { ok: false, feedback: lines.join(' ') };
  }
  // Same structure; now does it behave the same? The probes catch what the catalog
  // lines above do not spell out, such as a CHECK that allows the wrong values.
  // A probe may also carry `check`, a SELECT run after its sql when both sides accepted
  // it, compared like a select answer: that is how a DELETE's effect (CASCADE vs SET NULL)
  // gets graded, since both are accepted and differ only in what is left behind.
  const side = async (nsp, p) => {
    await db.exec(`BEGIN; SET LOCAL search_path TO ${nsp};`);
    try {
      const ok = await accepted(db, p.sql);
      return { ok, res: ok && p.check ? await lastResult(db, p.check).catch(() => null) : null };
    } finally { await db.exec('ROLLBACK;'); }
  };
  for (const p of q.probes || []) {
    const r = await side('qref', p), s = await side('qstu', p);
    if (r.ok !== s.ok) return { ok: false, feedback: `It ${s.ok ? 'accepts' : 'refuses'} ${p.label}; it should ${r.ok ? 'accept' : 'refuse'} it.` };
    if (r.res && compareRows(r.res, s.res, false))
      return { ok: false, feedback: `It accepts ${p.label}, but ${p.after || 'what is left afterward is not right'}.` };
  }
  return { ok: true, feedback: `Also handled ${(q.probes || []).length} test inserts correctly.` };
}

// Choice and short-answer questions need no database. The answer is an array of option
// letters (choice, multi) or the typed text (text, matched against q.accept).
const normText = t => String(t || '').toLowerCase().replace(/[.,;:!?"']/g, '').replace(/\s+/g, ' ').trim();
// q.wildcards: Learning Suite "Wildcard" answers, ported as it held them -- `*` is any run of
// characters, case is ignored, and the pattern must cover the whole (trimmed) answer.
const wildcard = (p, t) => new RegExp('^' + p.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
  .join('[\\s\\S]*') + '$', 'i').test(String(t || '').trim());
function gradeOffline(q, answer) {
  if (q.kind === 'text') {
    // q.number: the answer is a number, compared as one ("93", "93.0"; never "9.3" or "93 rows").
    if (q.number) {
      const t = String(answer || '').trim().replace(/,/g, '');
      const ok = /^-?\d+(\.\d+)?$/.test(t) && Number(t) === Number(q.answer);
      return { ok, feedback: ok ? '' : 'That is not the answer.' };
    }
    const ok = (q.accept || [q.answer]).some(a => normText(a) === normText(answer))
      || (q.wildcards || []).some(p => wildcard(p, answer));
    return { ok, feedback: ok ? '' : 'That is not the answer.' };
  }
  // A multi is scored per option (Nathan, 2026-10-15): each option is a true/false call worth an
  // equal share, earned by checking a keyed option or leaving an unkeyed one blank. `credit` is
  // the share of calls right. It replaced MyEducator's per-option points with negative marks for
  // wrong boxes, floored at 0, which zeroed students who knew most of the item. Practice quizzes
  // count only `ok`; exams count `credit`.
  // q.bonusOptions: options made extra credit after the fact. The rest share the question's
  // points; a bonus option called right adds one more share on top, so credit can pass 1, and a
  // wrong call costs nothing.
  if (q.kind === 'multi') {
    const picked = new Set(answer);
    const bonus = q.bonusOptions || [];
    const right = L => picked.has(L) === q.key.includes(L);
    const letters = 'ABCDEFGHIJ'.slice(0, q.options.length).split('').filter(L => !bonus.includes(L));
    const credit = (letters.filter(right).length + bonus.filter(right).length) / letters.length;
    const ok = letters.every(right);
    return { ok, credit, feedback: ok ? ''
      : 'At least one box is checked that should not be, or one is missing.' };
  }
  if ([...q.key].sort().join() === [...answer].sort().join()) return { ok: true, feedback: '' };
  return { ok: false, feedback: q.kind === 'multi'
    ? 'At least one box is checked that should not be, or one is missing.' : '' };
}

/**
 * Grade one answer.
 * @param db   a PGlite (or PGliteWorker) handle — the same call works in both
 * @param q    { id, kind: 'select'|'ddl'|'choice'|'multi'|'text', setup, answer, variants?, probes?, key?, accept?, wildcards? }
 * @param sql  the student's SQL; for choice/multi an array of letters, for text the text
 * @returns {Promise<{ok: boolean, feedback: string}>}
 */
export async function grade(db, q, sql) {
  const empty = !sql || !sql.length || (typeof sql === 'string' && !sql.trim());
  if (empty) return { ok: false, feedback: 'Nothing to check yet.' };
  if (['choice', 'multi', 'text'].includes(q.kind)) return gradeOffline(q, sql);
  try {
    return await (q.kind === 'ddl' ? gradeDdl : gradeSelect)(db, q, sql);
  } finally {
    await db.exec('SET search_path TO public; DROP SCHEMA IF EXISTS qref CASCADE; DROP SCHEMA IF EXISTS qstu CASCADE;').catch(() => {});
  }
}
