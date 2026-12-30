// The reader's level (under the profile icon), the chapter's progress line (right side) and its
// quiz. Every chapter ends with this file, after data-slug is set on <body>. In a chapter:
//   <div class="touchpoint" data-label="Primary keys"></div>   a stop on the line, placed before its
//        section. It fills as the exercises between it and the next stop are finished.
//   <a class="assessment" data-level="1" href="images/quiz-why-databases.json">Take the Level 1 quiz</a>
//        the end of the chapter. Passing the quiz earns the level and fills the whole line. A link
//        to anything else, such as a Canvas assignment, just opens; it can't report a level back.
// The level shown is the highest one earned. A reader who signs in to the book keeps it on
// every device; otherwise it is kept in this browser.
const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('chapter-bar.css', import.meta.url);
document.head.append(css);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ----- The level -----
const levels = (() => {
  try { return syncedStorage.define('levels:database-systems', { initial: () => [], merge: 'union' }); }
  catch { // no synced storage on this page
    let v = []; try { v = JSON.parse(localStorage.getItem('levels:database-systems') || '[]'); } catch { /* storage blocked */ }
    return { get: () => v, set(x) { v = x; try { localStorage.setItem('levels:database-systems', JSON.stringify(x)); } catch { /* not saved */ } }, subscribe() {} };
  }
})();
const earned = n => levels.get().includes(n);
const header = document.querySelector('.entry-header'), badge = el('div', 'level-badge');
badge.title = "The highest level you've earned. Pass the quiz at the end of a chapter to earn its level.";
header.classList.add('has-level'); header.append(badge);
new ResizeObserver(() => document.documentElement.style.setProperty('--top-bar', header.offsetHeight + 'px')).observe(header);
function showLevel() { const top = Math.max(0, ...levels.get()); badge.textContent = 'Level ' + top; badge.classList.toggle('none', !top); }

// ----- The progress line -----
const link = document.querySelector('a.assessment'), level = Number(link?.dataset.level) || 0;
const stops = [...document.querySelectorAll('.touchpoint')].map(mark => ({ mark, label: mark.dataset.label }));
if (link) stops.push({ mark: link, label: link.dataset.label || (level ? `Level ${level} quiz` : 'Assignment'), last: true });
const KEY = 'chapter.' + (document.body.dataset.slug || location.pathname) + '.quizzes', right = new Set();
try { JSON.parse(localStorage.getItem(KEY) || '[]').forEach(q => right.add(q)); } catch { /* storage blocked */ }
const watch = new MutationObserver(later), seen = new WeakSet();
const what = { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] };
let timer = 0;
function later() { timer ||= setTimeout(() => { timer = 0; count(); }, 60); }

if (stops.length > 1) {
  const pane = el('nav', 'chapter-line'), list = el('ol'); pane.setAttribute('aria-label', 'Chapter progress');
  for (const s of stops) {
    s.item = el('li'); s.go = el('a', '', ''); s.go.href = '#'; s.dot = el('span', 'dot'); s.say = el('span', 'sr-only');
    s.go.append(s.dot, el('span', 'name', s.label), s.say); s.item.append(s.go); list.append(s.item);
    s.go.addEventListener('click', e => { e.preventDefault(); goTo(s); });
  }
  pane.append(list); document.body.append(pane);
  let frame = 0;
  const here = () => { frame = 0; let now = 0; stops.forEach((s, i) => { if (s.mark.getBoundingClientRect().top < innerHeight * .4) now = i; });
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) now = stops.length - 1;
    stops.forEach((s, i) => i === now ? s.go.setAttribute('aria-current', 'location') : s.go.removeAttribute('aria-current')); };
  addEventListener('scroll', () => { frame ||= requestAnimationFrame(here); }, { passive: true }); here();
  watch.observe(document.querySelector('.post-body'), what);
  watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}
function goTo(s) {
  const y = s.mark.getBoundingClientRect().top + scrollY - (s.last ? innerHeight / 2 : header.offsetHeight + 12);
  scrollTo({ top: y, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function count() {
  if (stops.length < 2) return;
  const passed = level > 0 && earned(level);
  for (const s of stops) { s.all = 0; s.done = 0; }
  const add = (e, ok) => { let s = stops[0]; for (const t of stops) if (!t.last && t.mark.compareDocumentPosition(e) & 4) s = t; s.all++; if (ok) s.done++; };
  // Phones can't run the SQL, so exercises count only where they can be done.
  if (document.body.classList.contains('lab-gated')) for (const e of document.querySelectorAll('.tryit:not([data-optional])')) add(e, e.classList.contains('ex-done'));
  for (const e of document.querySelectorAll('.sheet-qs .sheet-answer')) add(e, !e.hidden);
  for (const e of document.querySelectorAll('div.a-quiz')) {
    const root = e.shadowRoot; if (!root) continue;
    if (!seen.has(e)) { seen.add(e); watch.observe(root, what); }
    // The quiz forgets answers on reload, so the right ones are remembered here. It shows one
    // question at a time; a quiz of several is done when that many of its questions are right.
    const prompt = root.querySelector('.prompt')?.textContent || '', first = e.dataset.barKey ||= prompt;
    const total = e.dataset.barTotal ||= root.querySelector('.progress')?.textContent.match(/of (\d+)/)?.[1] || 1;
    const key = prompt === first ? first : first + ' | ' + prompt;
    if (prompt && root.querySelector('.feedback.is-correct:not([hidden])') && !right.has(key)) {
      right.add(key); try { localStorage.setItem(KEY, JSON.stringify([...right])); } catch { /* not saved */ }
    }
    add(e, [...right].filter(k => k === first || k.startsWith(first + ' | ')).length >= total);
  }
  for (const s of stops) {
    const part = passed ? 1 : s.all ? s.done / s.all : 0;
    s.item.style.setProperty('--part', part); s.item.classList.toggle('full', part === 1);
    s.say.textContent = part === 1 ? ' (complete)' : part ? ' (started)' : '';
  }
}

// ----- The quiz -----
const LETTERS = 'ABCDEF', shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
let win = null;
link?.addEventListener('click', async e => {
  if (!/\.json$/.test(new URL(link.href).pathname)) return;
  e.preventDefault();
  if (!win) {
    let quiz;
    try { const r = await fetch(link.href); if (!r.ok) throw 0; quiz = await r.json(); }
    catch { if (!link.nextElementSibling?.matches('.assessment-note')) link.after(el('span', 'assessment-note', 'The quiz did not load. Check your connection and try again.')); return; }
    if (link.nextElementSibling?.matches('.assessment-note')) link.nextElementSibling.remove();
    win = el('dialog', 'level-quiz'); win.setAttribute('aria-label', `Level ${level} quiz`); document.body.append(win); ask(quiz);
  }
  win.showModal();
});
function ask(quiz) {
  const n = quiz.questions.length, form = el('form'), close = el('button', 'quiz-close', 'Back to the chapter');
  close.type = 'button'; close.addEventListener('click', () => win.close());
  form.append(el('h2', '', `Level ${level} quiz`), el('p', '', `Get at least ${quiz.pass} of ${n} right to earn Level ${level}. You can take it as many times as you need.`));
  const sets = quiz.questions.map((q, i) => {
    const set = el('fieldset'); set.append(el('legend', '', `${i + 1}. ${q.ask}`));
    shuffle(q.options.map((text, k) => ({ text, k }))).forEach(({ text, k }, j) => {
      const row = el('label'), pick = el('input'); pick.type = 'radio'; pick.name = 'q' + i; pick.value = k;
      row.append(pick, el('b', '', LETTERS[j]), el('span', '', text)); set.append(row);
    });
    const note = el('p', 'quiz-note'); note.hidden = true; set.append(note); form.append(set); return { q, set, note };
  });
  const result = el('p', 'quiz-result'), send = el('button', 'quiz-send', 'Submit'); result.setAttribute('role', 'status');
  form.append(result, send); win.replaceChildren(close, form); win.scrollTop = 0;
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (send.dataset.again) { ask(quiz); win.querySelector('input').focus(); return; }
    const picked = sets.map((_, i) => form.elements['q' + i].value), blank = picked.findIndex(v => v === '');
    if (blank >= 0) { result.textContent = `Answer question ${blank + 1} before you submit.`; sets[blank].set.querySelector('input').focus(); return; }
    const good = sets.map(({ q }, i) => Number(picked[i]) === q.answer), score = good.filter(Boolean).length, pass = score >= quiz.pass;
    sets.forEach(({ q, set, note }, i) => {
      set.classList.add(good[i] ? 'good' : 'bad'); set.querySelectorAll('input').forEach(x => { x.disabled = true; });
      note.hidden = false; note.textContent = good[i] ? 'Correct. ' + q.why : pass ? `Not quite. The answer is “${q.options[q.answer]}.” ${q.why}` : 'Not quite. ';
      const stop = stops.find(s => s.label === q.about);
      if (!good[i] && !pass && stop) { const back = el('button', 'quiz-review', 'Review: ' + q.about); back.type = 'button'; back.addEventListener('click', () => { win.close(); goTo(stop); }); note.append(back); }
    });
    result.className = 'quiz-result ' + (pass ? 'good' : 'bad');
    result.textContent = pass ? `You got ${score} of ${n}. You've earned Level ${level}!` : `You got ${score} of ${n}, and you need ${quiz.pass}. Review the ones you missed, then try again.`;
    if (pass) { if (!earned(level)) levels.set([...levels.get(), level].sort((a, b) => a - b)); send.remove(); refresh(); }
    else { send.textContent = 'Try again'; send.dataset.again = '1'; }
    result.scrollIntoView({ block: 'center' });
  });
}
function refresh() { showLevel(); count(); if (link && level) link.classList.toggle('earned', earned(level)); }
levels.subscribe(refresh); refresh();
