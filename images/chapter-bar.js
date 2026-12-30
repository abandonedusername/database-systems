// Puts the chapter's level badge and a progress bar in the top bar.
// Each chapter starts with (set the level here):
//   <link rel="stylesheet" href="images/chapter-bar.css">
//   <div class="chapter-level">Level 1 Proficiency</div>
// and ends with this file as its last script, after data-slug is set on <body>.
// The student earns the level by finishing the chapter's last activity (its final quiz or
// assignment); until then the badge is an outline.
// Progress counts what the student has finished in this browser: SQL exercises that
// gave the expected result, quiz questions answered correctly, spreadsheet questions submitted.
// Phones can't run the SQL, so exercises count only where they can be done.
const KEY = 'chapter.' + (document.body.dataset.slug || location.pathname) + '.quizzes';
const right = new Set();
try { JSON.parse(localStorage.getItem(KEY) || '[]').forEach(q => right.add(q)); } catch { /* storage blocked */ }

const header = document.querySelector('.entry-header'), level = document.querySelector('.chapter-level');
const status = document.createElement('div'), text = document.createElement('span'), bar = document.createElement('div'), fill = document.createElement('i');
status.className = 'chapter-status'; bar.className = 'chapter-progress';
bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'Chapter progress'); bar.setAttribute('aria-valuemin', 0);
bar.append(fill); if (level) status.append(level); status.append(text);
header.classList.add('has-level');
header.insertBefore(status, header.querySelector('.login-button')); header.append(bar);
const fit = () => document.documentElement.style.setProperty('--top-bar', header.offsetHeight + 'px');
new ResizeObserver(fit).observe(header); fit();

const watch = new MutationObserver(later), seen = new WeakSet();
const what = { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] };
let timer = 0;
function later() { timer ||= setTimeout(() => { timer = 0; count(); }, 60); }
function count() {
  const done = [], items = [];
  const add = (el, ok) => { items.push(el); done.push(ok); };
  if (document.body.classList.contains('lab-gated')) for (const el of document.querySelectorAll('.tryit')) add(el, el.classList.contains('ex-done'));
  for (const el of document.querySelectorAll('.sheet-qs .sheet-answer')) add(el, !el.hidden);
  for (const el of document.querySelectorAll('div.a-quiz')) {
    const root = el.shadowRoot; if (!root) continue;
    if (!seen.has(el)) { seen.add(el); watch.observe(root, what); }
    // The quiz forgets answers on reload, so the right ones are remembered here. It shows one
    // question at a time; a quiz of several is done when that many of its questions are right.
    const prompt = root.querySelector('.prompt')?.textContent || '', first = el.dataset.barKey ||= prompt;
    const total = el.dataset.barTotal ||= root.querySelector('.progress')?.textContent.match(/of (\d+)/)?.[1] || 1;
    const key = prompt === first ? first : first + ' | ' + prompt;
    if (prompt && root.querySelector('.feedback.is-correct:not([hidden])') && !right.has(key)) {
      right.add(key); try { localStorage.setItem(KEY, JSON.stringify([...right])); } catch { /* not saved */ }
    }
    add(el, [...right].filter(k => k === first || k.startsWith(first + ' | ')).length >= total);
  }
  const last = [...document.querySelectorAll('.tryit, .sheet-qs .sheet-answer, div.a-quiz')].at(-1), earned = Boolean(done[items.indexOf(last)]);
  if (level && last) {
    level.classList.toggle('earned', earned);
    level.title = earned ? 'You earned this level.' : "Finish this chapter's final quiz or assignment to earn this level.";
  }
  const n = done.filter(Boolean).length, all = done.length;
  text.textContent = all ? (n === all ? 'All done' : `${n} of ${all} done`) : '';
  bar.hidden = !all; fill.style.width = (all ? 100 * n / all : 0) + '%';
  bar.setAttribute('aria-valuemax', all); bar.setAttribute('aria-valuenow', n);
}
watch.observe(document.querySelector('.post-body'), what);
watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
count();
