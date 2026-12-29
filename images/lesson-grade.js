// Grading for a guided lesson launched from Canvas. No Canvas launch means no requests.
// A correct run of a graded exercise is saved on the grade server, which checks it again;
// nothing reaches Canvas until the student presses Submit (bot server /api/quiz/finish),
// as on the exams. Submit is final: the server refuses answers after it.
const quiz = document.body.dataset.lti;
const key = 'is302.lti.' + quiz;
const hash = new URLSearchParams(location.hash.slice(1));
const fresh = hash.has('lti');
let launch = {};
if (quiz && hash.has('lti')) {
  launch = Object.fromEntries(hash);
  try { sessionStorage.setItem(key, JSON.stringify(launch)); } catch { /* this load works */ }
  ['lti', 'api', 'who'].forEach(k => hash.delete(k));
  history.replaceState(null, '', location.pathname + location.search + (hash.size ? '#' + hash : ''));
} else if (quiz) {
  try { launch = JSON.parse(sessionStorage.getItem(key) || '{}') || {}; } catch { /* private mode */ }
}
const api = (launch.api || 'https://msb-2003855.taile6f128.ts.net').replace(/\/$/, '');
const graded = [...document.querySelectorAll('.tryit[data-check]:not([data-ungraded])')];
let submitted = false;
let btn, msg, banner, replaying = true, pending = 0;
const answers = (() => {
  try {
    const value = JSON.parse(localStorage.getItem(key + '.answers') || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
})();
let expired = false;
try {
  expired = !fresh && localStorage.getItem(key + '.expired') === '1';
  if (fresh) localStorage.removeItem(key + '.expired');
} catch { /* private mode */ }
const reopen = 'Reopen this assignment from Canvas before submitting.';
const unsavedText = 'Done here \u2014 not saved. Reopen this assignment from Canvas to re-save your answer.';
function persist() {
  try { localStorage.setItem(key + '.answers', JSON.stringify(answers)); } catch { /* private mode */ }
}
function updateButton() {
  if (btn) btn.disabled = expired || replaying || pending > 0;
}
function markSaved(el, saved) {
  el.classList.toggle('ex-unsaved', !saved);
  let tag = el.querySelector('.sdone');
  if (!tag) {
    const heading = el.querySelector('h3');
    if (heading) {
      tag = document.createElement('span');
      tag.className = 'sdone';
      heading.append(tag);
    }
  }
  if (saved) el.classList.add('ex-done');
  if (tag) tag.textContent = saved ? 'done \u2713' : 'done here \u2014 not saved';
}
function sessionExpired() {
  expired = true;
  try { localStorage.setItem(key + '.expired', '1'); } catch { /* private mode */ }
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'lesson-expired';
    banner.setAttribute('role', 'alert');
    banner.textContent = 'Your Canvas session has expired, so your answers are not being saved. Reopen this assignment from Canvas \u2014 your finished exercises will be re-saved automatically.';
    document.body.prepend(banner);
  }
  if (msg) msg.textContent = reopen;
  updateButton();
}
function checkSession(r, data) {
  if (r.status === 401 || /session.*expir|expir.*session/i.test(data.error || '')) {
    sessionExpired();
    throw new Error(reopen);
  }
}

function noteFor(el) {
  let note = el.querySelector('[data-canvas-save]');
  if (!note) {
    note = document.createElement('p');
    note.dataset.canvasSave = '';
    note.className = 'canvas-save';
    note.setAttribute('role', 'status');
    el.append(note);
  }
  return note;
}

export async function saveLessonResult(el, sql, passed = true) {
  if (!quiz || !launch.lti || submitted || !el.dataset.check || 'ungraded' in el.dataset) return false;
  // Keep the passing query, not a later edit or a partial-credit attempt.
  if (passed) {
    answers[el.id] = { sql, done: true, unsaved: true };
    persist();
  }
  const note = noteFor(el);
  if (expired) {
    sessionExpired();
    markSaved(el, false);
    note.textContent = unsavedText;
    return false;
  }
  pending++;
  updateButton();
  note.textContent = 'Saving your answer...';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 85000);
  try {
    const r = await fetch(api + '/api/quiz/submit', {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, signal: controller.signal,
      body: JSON.stringify({ auth: launch.lti, quiz, qid: el.id, sql })
    });
    const data = await r.json().catch(() => ({}));
    checkSession(r, data);
    if (!r.ok) throw new Error(data.error || 'Grade server error');
    if (passed && data.ok) {
      answers[el.id].unsaved = false;
      persist();
      markSaved(el, true);
    } else if (passed) markSaved(el, false);
    note.textContent = data.ok
      ? 'Answer saved. Press Submit at the end of the page when you are done.'
      : data.credit > 0
        ? `Partial credit saved (${Math.round(data.credit * 100)}%). Your best run on each question counts.`
        : 'The grade server did not confirm this result. Try again or ask your instructor.';
    return !!data.ok;
  } catch (e) {
    if (passed || expired) markSaved(el, false);
    note.textContent = expired ? unsavedText
      : 'Not saved. Your work is still checked here. Run the exercise again to retry. ' + e.message;
    return false;
  } finally {
    clearTimeout(timer);
    pending--;
    updateButton();
  }
}

if (quiz && launch.lti && graded.length) {
  const box = document.createElement('section');
  box.className = 'panel qsubmit';
  box.innerHTML = `<div class="panel-head"><b>Submit</b></div>
    <p>When you are done with the practice exercises, submit to send your score to Canvas. After that, your answers can no longer change.</p>
    <p class="row"><button type="button" class="run">Submit to Canvas</button></p>
    <p class="submsg" aria-live="polite"></p>`;
  graded[graded.length - 1].after(box);
  btn = box.querySelector('button');
  msg = box.querySelector('.submsg');
  updateButton();
  if (expired) sessionExpired();
  graded.forEach(el => {
    if (answers[el.id]?.unsaved) {
      markSaved(el, false);
      noteFor(el).textContent = expired ? unsavedText : 'Done here \u2014 not saved. Re-saving on this launch.';
    }
  });
  const finish = body => fetch(api + '/api/quiz/finish', {
    method: 'POST', headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ auth: launch.lti, quiz, ...body })
  }).then(async r => { const j = await r.json().catch(() => ({})); checkSession(r, j); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`); return j; });
  const done = j => {
    submitted = true;
    btn.remove();
    // attempts_allowed comes from the server (bots/quiz.py ATTEMPTS); null or 1 means one Submit.
    const left = j.attempts_allowed ? j.attempts_allowed - (j.attempts_used || 0) : 0;
    box.querySelector('p').textContent = left > 0
      ? `Submitted. You have ${left} more attempt${left > 1 ? 's' : ''}; Canvas keeps your better score.`
      : 'Submitted. Your answers can no longer change.';
    msg.textContent = j.passback === 'failed'
      ? 'Your score was saved but Canvas did not accept it yet. Tell your instructor.'
      : `Canvas score: ${+((j.kept ?? j.score) * graded.length).toFixed(1)} of ${graded.length} exercises.`;
    if (left <= 0 || box.querySelector('.retake')) return;
    // A new attempt keeps this browser's finished exercises: the relaunch replay re-saves them,
    // so a second attempt starts from the first one's work and only adds to it.
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'run retake';
    again.textContent = 'Start another attempt';
    const row = document.createElement('p');
    row.className = 'row';
    row.append(again);
    box.append(row);
    again.addEventListener('click', async () => {
      again.disabled = true;
      try { await finish({ retake: true }); }
      catch (e) { msg.textContent = 'Could not start another attempt: ' + e.message; again.disabled = false; return; }
      location.reload();
    });
  };
  // Peek before replay: a final submission must never send more answers.
  let checked = false;
  finish({ peek: true }).then(async j => {
    checked = true;
    if (j.submitted) { done(j); return; }
    let localDone = [];
    try { localDone = JSON.parse(localStorage.getItem('is302.lab.' + (document.body.dataset.slug || 'lesson') + '.done') || '[]'); }
    catch { /* private mode */ }
    const finished = graded.filter(el => el.classList.contains('ex-done') || answers[el.id]?.done
      || (Array.isArray(localDone) && localDone.includes(el.id)));
    let confirmed = 0;
    for (const [i, el] of finished.entries()) {
      if (expired) break;
      msg.textContent = `Re-saving ${i + 1} of ${finished.length} finished exercises\u2026`;
      const sql = answers[el.id]?.sql ?? el._lab?.ta.value ?? el.querySelector('textarea')?.value ?? '';
      if (await saveLessonResult(el, sql)) confirmed++;
    }
    if (!expired) msg.textContent = `Server confirmed ${confirmed} of ${finished.length} finished exercises.`;
  }).catch(e => {
    if (!expired) msg.textContent = 'Could not check submission status. Reload before submitting. ' + e.message;
  }).finally(() => {
    // A failed peek leaves submission disabled until status can be checked.
    replaying = !checked;
    updateButton();
  });
  let armed = false;
  btn.addEventListener('click', async () => {
    if (expired || replaying || pending || submitted) return;
    if (!armed) {
      const left = graded.filter(el => !el.classList.contains('ex-done')).length;
      msg.textContent = (left ? `You have ${left} unfinished exercise${left > 1 ? 's' : ''}. ` : '')
        + 'Press again to submit for good.';
      btn.textContent = 'Yes, submit';
      armed = true;
      return;
    }
    btn.disabled = true;
    msg.textContent = 'Submitting…';
    try { done(await finish({})); }
    catch (e) { msg.textContent = expired ? reopen : 'Not submitted: ' + e.message; updateButton(); }
  });
}
