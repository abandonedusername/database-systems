// Copies the live-SQL exercise code from the IS 302 course website into images/,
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
write('pgengine.js', swap(read('pgengine.js'), 'new Worker(`./pglite-worker.js?src=${src}`,',
  'new Worker(new URL(`./pglite-worker.js?src=${src}`, import.meta.url),', 'pgengine.js'));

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
console.log('Synced from', site);
