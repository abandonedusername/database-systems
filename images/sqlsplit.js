// Split a script into its statements, and say in plain words what a statement that
// returns no rows did. The Sandbox uses both: db.exec() hands back one result per
// statement but not the statement itself, and "0 rows affected" is what Postgres says
// for a CREATE TABLE -- true, and no help to a student who wants to know it worked.

/**
 * The statements in a script, in order, with blank ones dropped. Semicolons inside
 * quotes, quoted identifiers, dollar-quoted bodies and comments do not split.
 * @returns {string[]}
 */
export function splitStatements(sql) {
  const out = [];
  let start = 0, i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i], d = sql[i + 1];
    if (c === "'" || c === '"') {                        // '...' or "..." ('' / "" escape)
      i++;
      while (i < n && !(sql[i] === c && sql[i + 1] !== c)) i += sql[i] === c ? 2 : 1;
      i++;
    } else if (c === '-' && d === '-') {                  // -- to end of line
      while (i < n && sql[i] !== '\n') i++;
    } else if (c === '/' && d === '*') {                  // /* ... */
      const e = sql.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
    } else if (c === '$') {                               // $tag$ ... $tag$
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      if (m) {
        const e = sql.indexOf(m[0], i + m[0].length);
        i = e < 0 ? n : e + m[0].length;
      } else i++;
    } else if (c === ';') {
      out.push(sql.slice(start, i));
      start = ++i;
    } else i++;
  }
  out.push(sql.slice(start));
  return out.filter(s => s.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim());
}

const NAME = String.raw`((?:"[^"]+"|[\w$]+)(?:\s*\.\s*(?:"[^"]+"|[\w$]+))?)`;
const IFX = String.raw`(?:IF\s+(?:NOT\s+)?EXISTS\s+)?`;
const plural = (k, one, many = one + 's') => `${k.toLocaleString()} ${k === 1 ? one : many}`;
const names = s => s.split(',').map(x => x.trim().replace(/\s+(CASCADE|RESTRICT)$/i, '')).filter(Boolean).join(', ');

/**
 * What a statement with no result set did, in a few words -- "Created table loan",
 * "Inserted 60 rows into t". Null when it does not recognise the statement, so the
 * caller can fall back to Postgres's own "N rows affected".
 * @param stmt  one statement's SQL
 * @param affected  that statement's affectedRows, if any
 */
export function describe(stmt, affected) {
  const s = stmt.replace(/^(\s|--[^\n]*|\/\*[\s\S]*?\*\/)+/, '');
  const k = Number(affected) || 0;
  let m;
  const R = (src) => new RegExp('^' + src, 'i');

  if ((m = R(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL\s+|LOCAL\s+)?(?:TEMP|TEMPORARY)\s+|UNLOGGED\s+)?(TABLE|VIEW|MATERIALIZED\s+VIEW|SCHEMA|SEQUENCE|TYPE|DOMAIN|FUNCTION|PROCEDURE|EXTENSION|ROLE)\s+${IFX}${NAME}`).exec(s)))
    return `Created ${m[1].toLowerCase().replace(/\s+/g, ' ')} ${m[2]}`;
  if ((m = R(String.raw`CREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?${IFX}${NAME}?\s*ON\s+(?:ONLY\s+)?${NAME}`).exec(s)))
    return `Created ${m[1] ? 'unique ' : ''}index ${m[2] ? m[2] + ' ' : ''}on ${m[3]}`;
  if ((m = R(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+${NAME}`).exec(s)))
    return `Created trigger ${m[1]}`;
  if ((m = R(String.raw`DROP\s+(TABLE|VIEW|MATERIALIZED\s+VIEW|INDEX|SCHEMA|SEQUENCE|TYPE|DOMAIN|FUNCTION|PROCEDURE|TRIGGER|EXTENSION)\s+${IFX}([^;]+)`).exec(s)))
    return `Dropped ${m[1].toLowerCase().replace(/\s+/g, ' ')} ${names(m[2].replace(/\s+ON\s+.*$/i, ''))}`;
  if ((m = R(String.raw`ALTER\s+TABLE\s+${IFX}(?:ONLY\s+)?${NAME}\s+(.*)`).exec(s))) {
    const [, t, rest] = m;
    let a;
    if ((a = /^RENAME\s+TO\s+(\S+)/i.exec(rest))) return `Renamed table ${t} to ${a[1]}`;
    if ((a = /^RENAME\s+(?:COLUMN\s+)?(\S+)\s+TO\s+(\S+)/i.exec(rest))) return `Renamed column ${a[1]} to ${a[2]} in ${t}`;
    if ((a = /^ADD\s+(?:COLUMN\s+)?(?!CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK)(?:IF\s+NOT\s+EXISTS\s+)?(\S+)/i.exec(rest))) return `Added column ${a[1]} to ${t}`;
    if ((a = /^DROP\s+(?:COLUMN\s+)?(?!CONSTRAINT)(?:IF\s+EXISTS\s+)?(\S+)/i.exec(rest))) return `Dropped column ${a[1]} from ${t}`;
    if ((a = /^ADD\s+(?:CONSTRAINT\s+(\S+)\s+)?(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK)/i.exec(rest)))
      return `Added ${a[2].toLowerCase().replace(/\s+/g, ' ')}${/^(UNIQUE|CHECK)$/i.test(a[2]) ? ' constraint' : ''} ${a[1] ? a[1] + ' ' : ''}to ${t}`;
    if ((a = /^DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?(\S+)/i.exec(rest))) return `Dropped constraint ${a[1]} from ${t}`;
    if ((a = /^ALTER\s+(?:COLUMN\s+)?(\S+)/i.exec(rest))) return `Changed column ${a[1]} in ${t}`;
    return `Altered table ${t}`;
  }
  if ((m = R(String.raw`TRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?([^;]+)`).exec(s)))
    return `Emptied ${names(m[1].replace(/\s+(RESTART|CONTINUE)\s+IDENTITY.*$/i, ''))}`;
  if ((m = R(String.raw`SELECT\b[\s\S]*?\bINTO\s+(?:(?:TEMP|TEMPORARY|UNLOGGED)\s+)?(?:TABLE\s+)?${NAME}`).exec(s)))
    return `Created table ${m[1]}${k ? ` with ${plural(k, 'row')}` : ''}`;
  if ((m = R(String.raw`INSERT\s+INTO\s+${NAME}`).exec(s))) return `Inserted ${plural(k, 'row')} into ${m[1]}`;
  if ((m = R(String.raw`UPDATE\s+(?:ONLY\s+)?${NAME}`).exec(s))) return `Updated ${plural(k, 'row')} in ${m[1]}`;
  if ((m = R(String.raw`DELETE\s+FROM\s+(?:ONLY\s+)?${NAME}`).exec(s))) return `Deleted ${plural(k, 'row')} from ${m[1]}`;
  if ((m = R(String.raw`COMMENT\s+ON\s+(\w+)\s+${NAME}`).exec(s))) return `Commented on ${m[1].toLowerCase()} ${m[2]}`;
  if (/^DO\b/i.test(s)) return 'Ran the DO block';
  if (/^(BEGIN|START\s+TRANSACTION)\b/i.test(s)) return 'Started a transaction';
  if (/^(COMMIT|END)\b/i.test(s)) return 'Committed the transaction';
  if (/^ROLLBACK\b/i.test(s)) return 'Rolled back the transaction';
  if ((m = R(String.raw`SET\s+(?:SESSION\s+|LOCAL\s+)?([\w.]+)`).exec(s))) return `Set ${m[1]}`;
  if ((m = R(String.raw`GRANT\b`).exec(s))) return 'Granted privileges';
  if ((m = R(String.raw`REVOKE\b`).exec(s))) return 'Revoked privileges';
  return null;
}
