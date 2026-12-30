// Click the diagram, get SQL. Used by sandbox.js; the lesson pages import nothing
// from here, so their diagrams stay read-only.
//
// The model is deliberately dumb: we keep the set of tables and columns the student
// has picked, and re-emit the whole statement from that set every time. Trying to
// patch the existing text -- find the FROM, splice a name in, hope the caret is not
// inside a string literal -- is where this kind of feature usually dies. Re-emitting
// means the statement is always well-formed, and the student can still edit it by
// hand afterwards: the moment they type, we stop owning the text (see `detach`).
//
// What it will not do: invent a join path that the schema does not contain. If two
// picked tables have no foreign key between them, directly or through a table already
// picked, the second table is added to FROM and the student is told the join is theirs
// to write. A guessed ON clause that happens to run is worse than an obvious gap.

/** @returns {{picks:Set<string>, tables:string[]}} an opaque handle for one editor */
export function createBuilder() {
  return { tables: [], cols: [], owned: '' };
}

// A name may arrive schema-qualified (`analytics.summary`), and each half is quoted
// on its own -- quoting the whole thing would ask Postgres for one table whose name
// contains a dot.
const qpart = n => (/^[a-z_][a-z0-9_]*$/.test(n) ? n : '"' + String(n).replace(/"/g, '""') + '"');
const qname = n => String(n).split('.').map(qpart).join('.');

/**
 * Add a pick and return the new statement.
 *
 * @param b     the builder handle
 * @param fks   [{src_tbl, tgt_tbl, src_cols, tgt_cols}] from the live catalog
 * @param table table name that was clicked
 * @param col   column name, or null for a table header
 * @returns {{sql:string, added:string}} the whole statement, and the fragment that is
 *          new in it -- the caller flashes that fragment so the student can see what
 *          their click did without reading the whole query.
 */
export function pick(b, fks, table, col) {
  if (!b.tables.includes(table)) b.tables.push(table);
  if (col) {
    const q = `${table}.${col}`;
    if (!b.cols.includes(q)) b.cols.push(q);
  }
  const sql = emit(b, fks);
  return { sql, added: col ? `${qname(table)}.${qname(col)}` : joinFragment(b, fks, table) || qname(table) };
}

/** Forget every pick -- called when the student edits by hand, or hits Reset. */
export function resetBuilder(b) { b.tables = []; b.cols = []; b.owned = ''; }

/** True when `text` is still exactly what we last emitted, i.e. untouched by hand. */
export function ownsText(b, text) { return b.owned !== '' && text.trim() === b.owned.trim(); }

// The join path for `table`: the first FK connecting it to a table already in the
// query. Returns the ON clause fragment, or '' when there is no such FK.
function joinFragment(b, fks, table) {
  const others = b.tables.filter(t => t !== table);
  for (const f of fks || []) {
    const pairs = (f.src_cols || []).map((c, i) => [c, (f.tgt_cols || [])[i]]);
    if (!pairs.length) continue;
    if (f.src_tbl === table && others.includes(f.tgt_tbl)) {
      return `JOIN ${qname(table)} ON ` + pairs
        .map(([s, t]) => `${qname(table)}.${qname(s)} = ${qname(f.tgt_tbl)}.${qname(t)}`).join(' AND ');
    }
    if (f.tgt_tbl === table && others.includes(f.src_tbl)) {
      return `JOIN ${qname(table)} ON ` + pairs
        .map(([s, t]) => `${qname(f.src_tbl)}.${qname(s)} = ${qname(table)}.${qname(t)}`).join(' AND ');
    }
  }
  return '';
}

function emit(b, fks) {
  if (!b.tables.length) { b.owned = ''; return ''; }

  const select = b.cols.length
    // split at the LAST dot: the table half may itself be schema-qualified
    ? b.cols.map(q => { const i = q.lastIndexOf('.');
                        return `${qname(q.slice(0, i))}.${qname(q.slice(i + 1))}`; }).join(', ')
    : '*';

  // Order the FROM so every join has something to join to: start with the first
  // picked table, then repeatedly take whichever remaining table has an FK to one
  // already placed. Anything left over has no path and is appended to FROM.
  const placed = [b.tables[0]];
  const joins = [];
  const rest = b.tables.slice(1);
  let progress = true;
  while (rest.length && progress) {
    progress = false;
    for (let i = 0; i < rest.length; i++) {
      const frag = joinFragment({ tables: placed }, fks, rest[i]);
      if (frag) {
        joins.push(frag);
        placed.push(rest.splice(i, 1)[0]);
        progress = true;
        break;
      }
    }
  }

  let sql = `SELECT ${select}\nFROM ${qname(placed[0])}`;
  for (const j of joins) sql += `\n${j}`;
  for (const orphan of rest) {
    sql += `\n, ${qname(orphan)}   -- no foreign key to the tables above; add the join condition yourself`;
    placed.push(orphan);
  }
  sql += ';';
  b.owned = sql;
  return sql;
}
