// Shows the book on this computer with a pencil beside every part you point at.
// Click it, change the words on the page, and press Save. Each save goes into
// chapters/*.md, is committed, and is pushed to GitHub. Published pages never
// get the pencils: they are added here, not by the book.
//   node tools/edit.mjs [port] [--no-git] [--no-open]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), book = path.resolve(process.env.BOOK || path.join(here, '..'));
const flags = process.argv.slice(2), PORT = Number(flags.find(f => /^\d+$/.test(f)) || 8377);
const GIT = !flags.includes('--no-git'), ORIGINS = [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`];

// Availabooks' own build code, kept beside the book folder and shared by every book there.
const PLATFORM = 'a1a10d86618d97b43e2bc8c1a8d9f97e0050e0bc';
const platform = path.resolve(process.env.AVAILABOOKS_PLATFORM || path.join(here, '../../.availabooks-platform'));
if (!fs.existsSync(path.join(platform, 'node_modules', 'unified'))) {
  console.log('First run on this computer: getting the Availabooks build code (about a minute)...');
  const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: cmd === 'npm' });
  fs.mkdirSync(platform, { recursive: true });
  if (!fs.existsSync(path.join(platform, '.git'))) run('git', ['init', '-q'], platform);
  run('git', ['fetch', '-q', '--depth', '1', 'https://github.com/availabooks/availabooks.git', PLATFORM], platform);
  run('git', ['checkout', '-q', '--force', PLATFORM], platform);
  run('npm', ['ci', '-w', 'build', '--ignore-scripts', '--no-audit', '--no-fund'], platform);
}
const load = f => import(pathToFileURL(path.join(platform, f)).href);
const { buildBook, readConfig, systemVersionFor, templateUrlFor, markdownToHtml, htmlToMarkdown } = await load('build/index.js');
const { readBookFolder } = await load('build/scripts/build-local.mjs');
const { allBlocks } = await load('author/js/edit-blocks.js');
const parse5 = await import(pathToFileURL(createRequire(path.join(platform, 'build/package.json')).resolve('parse5')).href);

// ----- What can be edited in a chapter ---------------------------------------------------------------
// Each part is { kind, start, end }: where its words are in the chapter's text.
//   md    a markdown paragraph, heading, list, quote or table
//   html  the words of one element inside raw HTML
//   sql   the code of an exercise
//   text  anything else (a quiz, a figure), edited as its markdown
const INLINE = new Set(['a', 'b', 'strong', 'i', 'em', 'code', 'span', 'br', 'sub', 'sup', 'small', 'u', 'mark', 'kbd']);
const SKIP = new Set(['script', 'style', 'link', 'svg', 'textarea', 'button', 'select', 'template', 'img', 'input']);
const elements = n => (n.childNodes || []).filter(c => c.tagName);
const words = n => n.nodeName === '#text' ? n.value : (n.childNodes || []).map(words).join('');
const allInline = n => elements(n).every(c => INLINE.has(c.tagName) && allInline(c));

export function partsOf(text) {
  const parts = [], lineAt = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineAt.push(i + 1);
  const blocks = allBlocks(text);
  for (const b of blocks) {
    if (blocks.some(x => x.id.startsWith(b.id + '.'))) continue; // a box: the blocks inside it are edited
    const start = lineAt[b.start], raw = b.text, end = start + raw.length;
    if (/^\s*<!--/.test(raw) || /^:::/.test(raw)) continue;
    if (!/^\s*</.test(raw)) { parts.push({ kind: /^\s*(```|~~~|!\[)/.test(raw) ? 'text' : 'md', start, end, mark: start }); continue; }
    const walk = n => {
      for (const c of elements(n)) {
        if (SKIP.has(c.tagName)) continue;
        const at = c.sourceCodeLocation;
        const whole = at?.startTag && at?.endTag && { start: start + at.startTag.endOffset, end: start + at.endTag.startOffset, mark: start + at.startTag.endOffset - 1 };
        if (c.tagName === 'pre') { if (whole && /codeblock/.test(c.attrs.find(a => a.name === 'class')?.value)) parts.push({ kind: 'sql', ...whole }); }
        else if (allInline(c)) { if (whole && words(c).trim()) parts.push({ kind: 'html', ...whole }); }
        else walk(c);
      }
    };
    walk(parse5.parseFragment(raw, { sourceCodeLocationInfo: true }));
  }
  return parts.map((p, id) => ({ id, ...p }));
}
/** The chapter with each part numbered, so the page can say which one was clicked. */
function numbered(text, parts) {
  let out = '', at = 0;
  for (const p of [...parts].sort((a, b) => a.mark - b.mark)) {
    out += text.slice(at, p.mark) + (p.kind === 'md' || p.kind === 'text' ? `<!--edit:${p.id}-->\n\n` : ` data-edit="${p.id}"`);
    at = p.mark;
  }
  return out + text.slice(at);
}

// ----- Building --------------------------------------------------------------------------------------
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 12);
const versions = new Map(); // rev -> { file, text, parts }: what each page on screen was built from
let site = null, stamp = '', template = null, building = null;
const stampNow = () => ['config.json', 'chapters', 'images'].flatMap(f => {
  const full = path.join(book, f), s = fs.statSync(full);
  return s.isDirectory() ? fs.readdirSync(full).map(n => { const x = fs.statSync(path.join(full, n)); return n + x.mtimeMs + x.size; }) : [s.mtimeMs];
}).join('|');
async function build() {
  const now = stampNow(); if (site && now === stamp) return site;
  const files = readBookFolder(book), config = readConfig(files), pages = new Map();
  template ??= systemVersionFor(config) === 'dev' ? fs.readFileSync(path.join(platform, 'runtime/system/template.html'), 'utf8') : await (await fetch(templateUrlFor(config))).text();
  const chapters = Object.values(config.versions)[0].chapters;
  const names = fs.readdirSync(path.join(book, 'chapters')).filter(n => n.endsWith('.md')).sort();
  const marked = new Map(names.map(n => {
    const text = read(path.join(book, 'chapters', n)), parts = partsOf(text), rev = hash(n + text);
    versions.set(rev, { file: n, text, parts });
    const chapter = chapters.find(c => n === c.id + '.md' || n.replace(/^\d+-/, '') === c.id + '.md');
    if (chapter) pages.set(chapter.filename, rev);
    return ['chapters/' + n, numbered(text, parts)];
  }));
  while (versions.size > 60) versions.delete(versions.keys().next().value);
  for (const [f, text] of marked) files.files.set(f, text);
  const built = await buildBook({ book: files, config, template, target: 'pages', clips: {}, slug: config.appSlug, log: () => {} });
  const out = new Map(built.files);
  for (const [to, from] of built.copies) out.set(to, files.bytes(from));
  site = { out, pages }; stamp = now; return site;
}
const fresh = () => building ??= build().finally(() => { building = null; });

// ----- Editing ---------------------------------------------------------------------------------------
const fail = (message, code = 400) => { throw Object.assign(new Error(message), { code }); };
const entities = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const same = s => s.replace(/\s+/g, ' ').trim();
const plain = html => same(words(parse5.parseFragment(html)));
const sqlText = html => words(parse5.parseFragment(html)).replace(/^ $/gm, '');
const KEYWORDS = /\b(?:DROP|CREATE|ALTER|TABLE|VIEW|IF|NOT|EXISTS|INSERT|INTO|VALUES|SELECT|DISTINCT|FROM|WHERE|GROUP|ORDER|BY|HAVING|LIMIT|JOIN|LEFT|RIGHT|FULL|INNER|OUTER|ON|AS|AND|OR|IN|IS|NULL|PRIMARY|FOREIGN|KEY|REFERENCES|UNIQUE|CHECK|DEFAULT|ADD|COLUMN|CONSTRAINT|UPDATE|SET|DELETE|CASCADE|BETWEEN|LIKE|ASC|DESC|UNION|ALL|CASE|WHEN|THEN|ELSE|END|WITH)\b(?:\s+(?=\b))?/;
const TYPES = /\b(?:VARCHAR|CHAR|NUMERIC|DECIMAL)(?:\(\d+(?:,\s*\d+)?\))?|\b(?:SERIAL|INTEGER|INT|BIGINT|TEXT|DATE|TIMESTAMP|BOOLEAN)\b/;
function sqlHtml(sql) { // colors for phones and print; a blank line would end the HTML block, so it holds a space
  const token = new RegExp(`(--[^\\n]*)|('(?:[^']|'')*')|(${TYPES.source})|(${KEYWORDS.source})`, 'g');
  let out = '', at = 0;
  for (const m of sql.matchAll(token)) {
    const cls = m[1] ? 'c' : m[3] ? 't' : m[4] ? 'k' : '', body = m[0].trimEnd();
    out += entities(sql.slice(at, m.index)) + (cls ? `<span class="${cls}">${entities(body)}</span>${m[0].slice(body.length)}` : entities(m[0]));
    at = m.index + m[0].length;
  }
  return (out + entities(sql.slice(at))).replace(/^[ \t]*$/gm, '&#32;');
}
function clean(html, keepClasses) { // only words and their formatting come back from the page
  const root = parse5.parseFragment(html);
  const walk = n => {
    n.childNodes = (n.childNodes || []).flatMap(c => {
      if (c.nodeName === '#text') { c.value = c.value.replace(/\u00a0/g, ' ').replace(/\u200b/g, ''); return [c]; }
      if (!c.tagName || SKIP.has(c.tagName)) return [];
      walk(c);
      c.attrs = c.attrs.filter(a => a.name === 'href' ? !/^\s*(javascript|data):/i.test(a.value) : (keepClasses && ['class', 'title', 'target', 'rel'].includes(a.name)) || /^(colspan|rowspan|start)$/.test(a.name));
      if (keepClasses ? !INLINE.has(c.tagName) || (c.tagName === 'span' && !c.attrs.length) : /^(span|font|div)$/.test(c.tagName) && !(c.tagName === 'div')) return c.childNodes;
      if (!keepClasses && c.tagName === 'div') { c.tagName = c.nodeName = 'p'; }
      return [c];
    });
  };
  walk(root); return parse5.serialize(root);
}
function look(rev, id) {
  const v = versions.get(rev), part = v?.parts[id];
  return part ? { v, part, was: v.text.slice(part.start, part.end) } : fail('This page is out of date. Reload it and try again.', 409);
}
const roundTrips = was => { try { const html = markdownToHtml(was); return !/footnote|book-link|figure-link|<math|<figure/.test(html) && markdownToHtml(htmlToMarkdown(html).trim()).replaceAll(' class="email"', '').trim() === html.replaceAll(' class="email"', '').trim(); } catch { return false; } };
function open({ rev, id }) {
  const { part, was } = look(rev, id);
  if (part.kind === 'html') return { mode: 'inline', html: was };
  if (part.kind === 'sql') return { mode: 'text', label: 'SQL', text: sqlText(was) };
  if (part.kind === 'md' && roundTrips(was)) return { mode: 'block', html: markdownToHtml(was) };
  return { mode: 'text', label: /a-quiz/.test(was.split('\n')[0]) ? 'Quiz: put * before the right answer, and > before the explanation' : 'Markdown', text: /^```a-quiz\n[\s\S]*\n```$/.test(was) ? was.slice(10, -4) : was };
}
function replacement(kind, was, { html, text }) {
  if (kind === 'sql') { if (!text.trim()) fail('An exercise needs some SQL.'); return sqlHtml(text.replace(/\r/g, '').trimEnd()); }
  if (kind === 'html') {
    const next = clean(html, true).replace(/\s*\n\s*(?=\n)/g, '').trim();
    return plain(next) ? next : fail("This part can't be left empty.");
  }
  if (html == null) {
    const next = text.replace(/\r/g, '').replace(/^\n+|\s+$/g, '');
    if (!/^```a-quiz\n[\s\S]*\n```$/.test(was)) return next;
    if (/```/.test(next) || !/^\d+\.\s/m.test(next) || !/^\*[A-Za-z]\)\s/m.test(next)) fail('A quiz needs a numbered question and a right answer marked with *, such as *b) ...');
    return '```a-quiz\n' + next.replace(/\n{2,}/g, '\n') + '\n```';
  }
  const tidy = clean(html, false); if (!plain(tidy)) return '';
  const next = htmlToMarkdown(tidy).trim();
  const letters = h => plain(h).replace(/\s/g, '');
  if (letters(markdownToHtml(next)) !== letters(tidy)) fail("Something here couldn't be saved as it looks. Try simpler formatting.");
  return /^>/.test(was) && !/^>/.test(next) ? next.replace(/^/gm, '> ') : next;
}
let last = null; // for Undo: { file, before, after }
async function save(body) {
  const { v, part, was } = look(body.rev, body.id), file = path.join(book, 'chapters', v.file), now = read(file);
  const next = replacement(part.kind, was, body);
  if (next === was) return { same: true };
  let at = part.start;
  if (now !== v.text) { // changed since this page loaded: only save if this part is still there, once
    at = now.indexOf(was);
    if (at < 0 || now.indexOf(was, at + 1) >= 0) fail('The chapter changed since you opened this page. Copy your words, reload, and try again.', 409);
  }
  let before = now.slice(0, at), after = now.slice(at + was.length);
  if (!next) after = after.replace(/^\n+/, '');
  await write(v.file, now, before + next + after); return { saved: true };
}
async function undo() {
  if (!last || read(path.join(book, 'chapters', last.file)) !== last.after) fail('There is nothing to undo.', 409);
  const { file, before, after } = last; await write(file, after, before); last = null; return { saved: true };
}
async function write(name, before, after) {
  const file = path.join(book, 'chapters', name), had = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, /\r\n/.test(had) ? after.replace(/\n/g, '\r\n') : after);
  try { await fresh(); } catch (e) { fs.writeFileSync(file, had); fail('The book would not build with that change, so it was not saved. ' + e.message); }
  last = { file: name, before, after }; await commit(name);
}

// ----- Git -------------------------------------------------------------------------------------------
const git = (...args) => promisify(execFile)('git', args, { cwd: book, windowsHide: true });
let pushing = 0, trouble = '';
async function commit(name) {
  if (!GIT) return;
  try { await git('commit', '-q', '-m', `Edit ${name} in the book editor`, '--', 'chapters/' + name); trouble = ''; }
  catch (e) { trouble = 'Saved in the file, but not committed: ' + (e.stderr || e.message).trim().slice(0, 200); return; }
  clearTimeout(pushing); pushing = setTimeout(push, 15000);
}
async function push() {
  pushing = 0;
  try { try { await git('push', '-q'); } catch { await git('pull', '-q', '--rebase', '--autostash'); await git('push', '-q'); } trouble = ''; }
  catch (e) { trouble = 'Saved on this computer, but GitHub did not take it: ' + (e.stderr || e.message).trim().slice(0, 200); console.log(trouble); }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { if (pushing) { clearTimeout(pushing); console.log('Sending your last edits to GitHub...'); await push(); } process.exit(); });

// ----- The server ------------------------------------------------------------------------------------
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const actions = { open, save, undo, status: () => ({ trouble, waiting: Boolean(pushing) }) };
let queue = Promise.resolve();
const server = http.createServer(async (req, res) => {
  const send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  try {
    if (!ORIGINS.includes('http://' + req.headers.host)) return send(403, 'text/plain', 'Only this computer can use the editor.');
    const url = new URL(req.url, ORIGINS[0]), name = decodeURIComponent(url.pathname).slice(1) || '1.html';
    if (name.startsWith('_edit/') && req.method === 'POST') { // only from the page itself, not another website
      if (!ORIGINS.includes(req.headers.origin) || !/^application\/json/.test(req.headers['content-type'])) return send(403, 'text/plain', 'No.');
      let raw = ''; for await (const part of req) { raw += part; if (raw.length > 2e6) return send(413, 'text/plain', 'Too long.'); }
      const action = Object.hasOwn(actions, name.slice(6)) && actions[name.slice(6)]; if (!action) return send(404, 'text/plain', 'No.');
      const turn = queue.then(() => action(JSON.parse(raw))); queue = turn.catch(() => {});
      try { return send(200, TYPE['.json'], JSON.stringify(await turn)); }
      catch (e) { return send(e.code >= 400 ? e.code : 500, TYPE['.json'], JSON.stringify({ error: e.message })); }
    }
    if (name === '_edit/client.js') return send(200, TYPE['.js'], fs.readFileSync(path.join(here, 'edit-client.js')));
    const { out, pages } = await fresh(), file = out.get(name);
    if (file == null) return send(404, 'text/plain', 'Not found');
    if (!pages.has(name)) return send(200, TYPE[path.extname(name)] || 'application/octet-stream', Buffer.from(file));
    const html = typeof file === 'string' ? file : Buffer.from(file).toString('utf8');
    send(200, TYPE['.html'], html.replace(/<body[^>]*>/, m => `${m}\n<script src="/_edit/client.js" data-rev="${pages.get(name)}"></script>`));
  } catch (e) { console.error(e); if (!res.headersSent) send(500, 'text/plain; charset=utf-8', 'The book did not build:\n\n' + e.message); }
});
server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? `The editor is already running: ${ORIGINS[0]}/1.html` : e.message); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); });
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Edit the book at ${ORIGINS[0]}/1.html\nKeep this window open while you edit.`);
  if (!flags.includes('--no-open') && process.platform === 'win32') spawn('explorer.exe', [ORIGINS[0] + '/1.html'], { detached: true, stdio: 'ignore' }).unref();
});
