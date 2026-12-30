// Copies the live-SQL exercise code and the Sandbox from the IS 302 course website into images/,
// with the changes it needs to run inside a book chapter. The builder ships only
// top-level files in images/, so everything is flattened there.
// Don't edit the copies: fix the website's file, then run
//   node tools/sync-lab.mjs [path to course-website]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(process.argv[2] || path.join(here, '../../../!teaching/IS302/course-website'));
const out = path.join(here, '../images');
const read = f => fs.readFileSync(path.join(site, f), 'utf8').replace(/\r\n/g, '\n');
const write = (f, s) => fs.writeFileSync(path.join(out, f), s);
const swap = (s, from, to, what) => { if (!s.includes(from)) throw new Error(`${what} changed on the website; update sync-lab.mjs`); return s.replace(from, to); };

for (const f of ['schema.js', 'lesson-grade.js', 'quizgrade.js', 'sqlsplit.js', 'pglite-worker.js', 'lab.js']) write(f, read(f));
write('codemirror.bundle.js', read('vendor/codemirror/codemirror.bundle.js'));
write('cmeditor.js', swap(read('cmeditor.js'), './vendor/codemirror/', './', 'cmeditor.js'));
// PGlite's affectedRows is a running total over the whole script; each result wants its own.
write('pgengine.js', swap(swap(read('pgengine.js'), 'new Worker(`./pglite-worker.js?src=${src}`,',
  'new Worker(new URL(`./pglite-worker.js?src=${src}`, import.meta.url),', 'pgengine.js'),
  '  const list = Array.isArray(out) ? out : [out];\n',
  `  // PGlite's affectedRows is a running total over the whole script; each card wants its own.
  const list = (Array.isArray(out) ? out : [out]).map((r, i, all) =>
    r && r.affectedRows != null && i ? { ...r, affectedRows: r.affectedRows - (all[i - 1]?.affectedRows ?? 0) } : r);
`, 'pgengine.js results'));

// The website theme, limited to .is302 so it styles the exercises and not the book.
const css = read('theme.css')
  .replace(/:root(\[[^\]]*\]|:not\([^)]*\))/g, ':root$1 :scope').replace(/:root(?!\[|:not)/g, ':scope')
  .replace(/(^|[\s,}])(?:body|html)(?=\s*[,{])/g, '$1:scope')
  .replace(/(^|[\s,}])((?:body|html)[.[:][^\s,{]*)(?=\s+[^{\s,])/g, '$1$2 :scope');

// The exercise layout lives in the lesson page's own <style>. A chapter has several
// .is302 blocks, so exercises are numbered from <body>, not from each block.
const page = read('unit1-module1.html');
const pageCss = swap(page.slice(page.indexOf('<style>') + 7, page.indexOf('</style>')),
  '.lesson { counter-reset: ex; }', '', 'unit1-module1.html styles')
  .replace(/body\.lab-gated /g, 'body.lab-gated :scope ');
write('is302.css', `body { counter-reset: ex; }
@scope (.is302) {
${css}
${pageCss}
:scope.lesson { margin: 1.5rem 0; padding: 0; max-width: none; background: none; }
}
`);

// ----- The Sandbox: images/sandbox.html, opened by images/sandbox-button.js -----
// Left out: the site's menus, sign-in (so saved workspaces) and Ask the TA.
for (const f of ['edtabs.js', 'querybuilder.js']) write(f, read(f));
write('sandbox-theme.css', read('theme.css'));
// The website lets a query start while a sample database is still loading. Both then run in one
// transaction, and the load can be undone. Here they take turns, and a query waits for the load.
let box = read('sandbox.js');
for (const [from, to] of [
  ['fetch(`data/${id}.sql`)', 'fetch(`sandbox-data-${id}.sql`)'],
  ["'data/catalog.json'", "'sandbox-catalog.json'"],
  ['async function ensureDataset(id) {', `const turns = new WeakMap();     // database -> when its last load or run ends
async function takeTurn(on) {
  const before = turns.get(on);
  let done;
  turns.set(on, new Promise(r => { done = r; }));
  await before;
  return done;
}

async function ensureDataset(id) {`],
  [`    if (db !== mine) return;                    // Reset swapped the database out
    await db.exec(\`CREATE SCHEMA`, `    if (db !== mine) return;                    // Reset swapped the database out
    const done = await takeTurn(mine);
    try {
    if (db !== mine) return;
    await db.exec(\`CREATE SCHEMA`],
  ['  seeded.clear();\n', '  seeded.clear();\n  seeding.clear();              // a load cut off by Stop never finishes\n'],
  ['    seeded.add(id);\n  })();', '    seeded.add(id);\n    } finally { done(); }\n  })();'],
  ['    const mine = db;                                // Stop swaps db out from under us\n', `    const mine = db;                                // Stop swaps db out from under us
    await Promise.allSettled([...seeding.values()]);
    if (db !== mine) return;
    const done = await takeTurn(mine);
    if (db !== mine) return;
    try { await runTurn(mine, sql, tab, ranIn, picked); } finally { done(); }
  }

  async function runTurn(mine, sql, tab, ranIn, picked) {
`],
]) box = swap(box, from, to, 'sandbox.js: ' + from.slice(0, 50));
write('sandbox.js', box);

// This book's repository is public, so it carries only the course's own databases and the
// public ones whose license clearly lets us pass them on (notices: sandbox-licenses.html).
const COURSE = ['trucks', 'museum', 'hudsonu', 'f1', 'raft'], PUBLIC = ['chinook', 'pagila', 'netflix', 'elements', 'happiness'];
const LICENSE = { pagila: 'PostgreSQL License', netflix: 'CC0', elements: 'ISC', happiness: 'CC0' };
for (const id of [...COURSE, ...PUBLIC]) {
  let sql = read(`data/${id}.sql`);
  if (['museum', 'hudsonu'].includes(id)) sql = sql.replace(/^(?:--.*\n|\n)+/, ''); // notes about the website's own upkeep
  if (id === 'raft') sql = sql.replace(/^\s*--.*\n/gm, '');
  write(`sandbox-data-${id}.sql`, sql);
}
const all = JSON.parse(read('data/catalog.json')).public;
write('sandbox-catalog.json', JSON.stringify({ public: PUBLIC.map(id => {
  const row = all.find(r => r.id === id); if (!row) throw new Error(`${id} is gone from the website's catalog`);
  return { ...row, license: LICENSE[id] || row.license };
}) }, null, 1) + '\n');

const cut = (s, from, to, what) => {
  const a = s.indexOf(from), b = s.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`${what} changed in sandbox.html; update sync-lab.mjs`);
  return s.slice(0, a) + s.slice(b);
};
let sb = read('sandbox.html').replace(/<!--[\s\S]*?-->\s*/g, '');
sb = cut(sb, '<header class="topbar">', '<main class="lesson"', 'the top bar and menu');
sb = cut(sb, '<div class="pagenav">', '</main>', 'the page links');
sb = cut(sb, '</main>', '<script type="module" src="sandbox.js">', 'the footer and scripts').replace('<script type="module" src="sandbox.js">', '</main>\n<script type="module" src="sandbox.js">');
sb = cut(sb, '<script type="module" src="askta.js">', '</body>', 'the end of the page');
for (const [from, to] of [
  ['<title>Sandbox · IS 302</title>', '<title>SQL Sandbox · Database Design and Management</title>'],
  ['href="theme.css"', 'href="sandbox-theme.css"'],
  ['vendor/codemirror/', ''],
  ['<h1>Sandbox</h1>', '<h1>SQL Sandbox</h1>'],
  ['one of fifteen public databases', `one of ${PUBLIC.length} public databases`],
  ['CC BY 4.0</a>.</p>', 'CC BY 4.0</a>.\n      <a href="sandbox-licenses.html">Credits for the other databases</a>.</p>'],
  ['</style>', '  body { background-image: none; } /* the stripe behind the website menu */\n  .lesson { padding: 1rem clamp(.75rem, 2vw, 2rem) 2rem; margin: 0; }\n</style>'],
]) sb = swap(sb, from, to, 'sandbox.html: ' + from);
write('sandbox.html', sb);
console.log('Synced from', site);
