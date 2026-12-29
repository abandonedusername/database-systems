// The pencils and the editor, added to pages by tools/edit.mjs. Never part of the published book.
(() => {
  const REV = document.currentScript.dataset.rev, el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls || ''; if (text) e.textContent = text; return e; };
  // An exercise box remembers its SQL; after its SQL is edited here, forget the old copy before the box loads.
  for (const k of JSON.parse(sessionStorage.getItem('ed.forget') || '[]')) localStorage.removeItem(k);
  sessionStorage.removeItem('ed.forget');
  const show = on => document.documentElement.classList.toggle('ed-showall', on);
  show(sessionStorage.getItem('ed.showall') === '1');
  const css = el('style'); css.textContent = `
.ed-pencil,.ed-bar,.ed-chip,.ed-toast,.ed-text{font:14px/1.35 "Segoe UI",system-ui,sans-serif;color:#1a1f2b}
.ed-pencil{position:absolute;z-index:8000;width:32px;height:30px;padding:0;border:1px solid #1a66d2;border-radius:6px;background:#fff;color:#1a66d2;font-size:17px;line-height:1;cursor:pointer;box-shadow:0 1px 5px rgba(0,0,0,.2)}
.ed-pencil:hover,.ed-pencil:focus-visible{background:#1a66d2;color:#fff}
.ed-over{outline:1.5px dashed #7aa7e8!important;outline-offset:3px}
.ed-on{outline:2px solid #1a66d2!important;outline-offset:4px;background:#fff!important;cursor:text;min-height:1em}
.ed-bar{position:fixed;z-index:9500;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:6px;align-items:center;max-width:calc(100vw - 24px);box-sizing:border-box;padding:8px 10px;border:1px solid #aeb5c0;border-radius:10px;background:#fff;box-shadow:0 6px 26px rgba(20,30,50,.3)}
.ed-bar button,.ed-toast button{font:inherit;color:inherit;padding:5px 11px;border:1px solid #aeb5c0;border-radius:6px;background:#fff;cursor:pointer}
.ed-bar button:hover,.ed-toast button:hover{background:#eef1f5}
.ed-bar .go{background:#157347;border-color:#157347;color:#fff;font-weight:600}.ed-bar .go:hover{background:#0f5a37}
.ed-bar input{font:inherit;padding:5px 8px;border:1px solid #aeb5c0;border-radius:6px;width:16rem;max-width:60vw}
.ed-bar .msg{flex-basis:100%;text-align:center;color:#b91c1c}.ed-bar .msg:empty{display:none}
.ed-chip{position:fixed;z-index:7999;right:14px;bottom:76px;padding:7px 12px;border:1px solid #aeb5c0;border-radius:8px;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.15);cursor:pointer}
.ed-chip input{margin:0 6px 0 0}
.ed-toast{position:fixed;z-index:9400;left:50%;bottom:18px;transform:translateX(-50%);padding:9px 14px;border-radius:9px;background:#1b2a4a;color:#fff;box-shadow:0 6px 26px rgba(20,30,50,.3);max-width:90vw}
.ed-toast button{margin-left:10px;color:#1a1f2b;padding:3px 10px}
.ed-text{margin:10px 0}.ed-text b{display:block;margin-bottom:5px}
.ed-text textarea{box-sizing:border-box;width:100%;padding:10px;border:2px solid #1a66d2;border-radius:6px;font:14px/1.5 Consolas,monospace;color:#1a1f2b;background:#fff;resize:vertical}
.ed-showall .sheet-answer[hidden]{display:block!important}
.ed-showall .is302 .tryit>.callout{display:flex!important}`;
  document.head.append(css);
  const ask = async (what, body) => {
    let r; try { r = await fetch('/_edit/' + what, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }); }
    catch { throw new Error('The editor stopped running. Copy your words, start it again, and reload.'); }
    const j = await r.json().catch(() => ({ error: 'Something went wrong.' })); if (!r.ok) throw new Error(j.error); return j;
  };

  document.addEventListener('DOMContentLoaded', () => {
    // A markdown part is the element after its numbered comment; an HTML part carries its number.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT), marks = [];
    while (walker.nextNode()) if (/^edit:\d+$/.test(walker.currentNode.data)) marks.push(walker.currentNode);
    const markOf = new Map(marks.map(m => [m.data.slice(5), m]));
    const partFor = id => document.querySelector(`[data-edit="${id}"]`) || (n => { do n = n?.nextSibling; while (n && n.nodeType !== 1); return n; })(markOf.get(String(id)));
    for (const m of marks) { const t = partFor(m.data.slice(5)); if (t && !t.dataset.edit) t.dataset.edit = m.data.slice(5); }
    // A quiz replaces its block when it starts, so find it again from its comment.
    const idOf = t => {
      if (!t?.closest || t.closest('.ed-bar,.ed-chip,.ed-toast,.ed-pencil,.ed-text')) return null;
      const box = t.closest('.sqlbox'); if (box) { const pre = box.closest('.tryit')?.querySelector('pre[data-edit]'); return pre && { id: pre.dataset.edit, at: box }; }
      const quiz = t.closest('div.a-quiz'); if (quiz) for (const [id] of markOf) if (partFor(id) === quiz) return { id, at: quiz };
      const p = t.closest('[data-edit]'); return p && { id: p.dataset.edit, at: p };
    };
    let over = null, editing = null, hide = 0;
    const pencil = el('button', 'ed-pencil', '\u270E'); pencil.type = 'button'; pencil.title = 'Edit this'; pencil.setAttribute('aria-label', 'Edit this part'); pencil.hidden = true; document.body.append(pencil);
    const drop = () => { over?.at.classList.remove('ed-over'); over = null; pencil.hidden = true; };
    const put = y => { // right beside the part, level with the pointer, so a straight move reaches it
      const r = over.at.getBoundingClientRect(), pinned = over.at.closest('.entry-header');
      pencil.style.position = pinned ? 'fixed' : 'absolute';
      const top = Math.max(r.top - 3, Math.min(y - 15, r.bottom - 27)), left = Math.min(r.right - 3, document.documentElement.clientWidth - 34);
      pencil.style.top = top + (pinned ? 0 : scrollY) + 'px'; pencil.style.left = left + (pinned ? 0 : scrollX) + 'px'; pencil.style.zIndex = 8000;
    };
    document.addEventListener('mousemove', e => {
      if (editing || pencil.contains(e.target)) { clearTimeout(hide); hide = 0; return; }
      const hit = idOf(e.target);
      if (!hit) { if (over && !hide) hide = setTimeout(() => { hide = 0; drop(); }, 700); return; }
      clearTimeout(hide); hide = 0;
      if (over?.at !== hit.at) { drop(); over = hit; hit.at.classList.add('ed-over'); pencil.hidden = false; }
      put(e.clientY);
    });
    pencil.addEventListener('click', () => { const p = over; drop(); if (p) start(p); });

    async function start({ id, at }) {
      let got; try { got = await ask('open', { rev: REV, id: +id }); } catch (e) { return toast(e.message); }
      const bar = el('div', 'ed-bar'), msg = el('div', 'msg'), rich = got.mode !== 'text';
      const btn = (text, fn, cls) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('mousedown', e => e.preventDefault()); b.addEventListener('click', fn); bar.append(b); return b; };
      let host, value, undoLook;
      if (rich) {
        if (got.mode === 'inline') { host = at; const was = [...at.childNodes]; host.innerHTML = got.html; undoLook = () => { host.replaceChildren(...was); host.classList.remove('ed-on'); host.removeAttribute('contenteditable'); }; }
        else { host = el('div'); host.innerHTML = got.html; at.replaceWith(host); undoLook = () => host.replaceWith(at); }
        host.contentEditable = 'true'; host.spellcheck = true; host.classList.add('ed-on');
        document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false);
        value = () => ({ html: host.innerHTML });
        host.addEventListener('paste', e => { e.preventDefault(); let t = e.clipboardData.getData('text/plain'); if (got.mode === 'inline') t = t.replace(/\s*\n\s*/g, ' '); document.execCommand('insertText', false, t); });
        host.addEventListener('drop', e => e.preventDefault());
        host.addEventListener('click', e => e.preventDefault());
        const cmd = (text, title, fn) => { const b = btn(text, fn); b.title = title; b.setAttribute('aria-label', title); return b; };
        cmd('B', 'Bold', () => document.execCommand('bold')).style.fontWeight = 700;
        cmd('I', 'Italic', () => document.execCommand('italic')).style.fontStyle = 'italic';
        cmd('</>', 'Code', () => {
          const s = getSelection(), n = s.anchorNode, c = (n?.nodeType === 1 ? n : n?.parentElement)?.closest('code');
          if (c && host.contains(c)) { c.replaceWith(...c.childNodes); return; }
          if (s.isCollapsed || !host.contains(s.anchorNode)) return; const t = el('code', '', s.toString()); t.removeAttribute('class');
          document.execCommand('insertHTML', false, t.outerHTML);
        });
        cmd('Link', 'Link', () => {
          const s = getSelection(); if (!s.rangeCount || !host.contains(s.anchorNode)) return;
          const n = s.anchorNode, a = (n.nodeType === 1 ? n : n.parentElement).closest('a'); if (s.isCollapsed && !a) { msg.textContent = 'Select the words for the link first.'; return; }
          const range = s.getRangeAt(0).cloneRange(); if (a) range.selectNodeContents(a);
          bar.querySelector('input')?.remove(); const box = el('input'); box.type = 'url'; box.placeholder = 'https:// then Enter (empty removes it)'; box.value = a?.getAttribute('href') || ''; msg.textContent = ''; msg.before(box); box.focus();
          box.addEventListener('keydown', e => {
            e.stopPropagation(); if (e.key !== 'Enter' && e.key !== 'Escape') return; e.preventDefault(); const u = box.value.trim(); box.remove(); host.focus();
            const s = getSelection(); s.removeAllRanges(); s.addRange(range); if (e.key === 'Escape') return;
            if (u) document.execCommand('createLink', false, /^(https?:|mailto:|#|\/)/i.test(u) ? u : 'https://' + u); else document.execCommand('unlink');
          });
        });
      } else {
        host = el('div', 'ed-text'); const area = el('textarea'); area.value = got.text; area.rows = Math.min(24, got.text.split('\n').length + 2); area.spellcheck = got.label !== 'SQL';
        area.setAttribute('aria-label', got.label); host.append(el('b', '', got.label), area); at.after(host); const shown = at.style.display; at.style.display = 'none';
        undoLook = () => { host.remove(); at.style.display = shown; }; value = () => ({ text: area.value });
      }
      const first = JSON.stringify(value()), dirty = () => JSON.stringify(value()) !== first;
      const close = () => { undoLook(); bar.remove(); editing = null; };
      const cancel = () => { if (!dirty() || bar.dataset.sure) return close(); bar.dataset.sure = 1; msg.textContent = 'Press Cancel again to throw away this change.'; };
      let busy = false;
      const save = async () => {
        if (busy) return; if (!dirty()) return close(); busy = true; go.textContent = 'Saving\u2026'; msg.textContent = '';
        try {
          const top = host.getBoundingClientRect().top, r = await ask('save', { rev: REV, id: +id, ...value() }); if (r.same) return close();
          if (got.label === 'SQL') { const all = [...document.querySelectorAll('.tryit')], t = at.closest('.tryit'); sessionStorage.setItem('ed.forget', JSON.stringify([`is302.lab.${document.body.dataset.slug || 'lesson'}.${t.id || 'ex' + (all.indexOf(t) + 1)}`])); }
          sessionStorage.setItem('ed.back', JSON.stringify({ id, top })); editing = null; location.reload();
        } catch (e) { busy = false; go.textContent = 'Save'; msg.textContent = e.message; }
      };
      btn('Cancel', cancel); const go = btn('Save', save, 'go'); bar.append(msg); document.body.append(bar);
      // The toolbar sits just above the part being edited, or just below when there is no room, and follows it.
      const seat = () => {
        if (!bar.isConnected) return; const r = host.getBoundingClientRect(), h = bar.offsetHeight, roof = (document.querySelector('.entry-header')?.offsetHeight || 0) + 8;
        const above = r.top - h - 10, below = r.bottom + 10, floor = innerHeight - h - 10;
        bar.style.top = Math.max(roof, Math.min(above >= roof || below > floor ? above : below, floor)) + 'px';
        requestAnimationFrame(seat);
      };
      seat();
      editing = { dirty }; document.querySelector('.ed-toast')?.remove();
      host.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || (e.key === 'Enter'))) { e.preventDefault(); save(); }
        else if (e.key === 'Enter' && got.mode === 'inline') e.preventDefault();
      });
      (host.querySelector('textarea') || host).focus({ preventScroll: !!rich });
      if (rich) { const s = getSelection(), r = document.createRange(); r.selectNodeContents(host); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
    }
    addEventListener('beforeunload', e => { if (editing?.dirty()) e.preventDefault(); });

    function toast(text, undo) {
      document.querySelector('.ed-toast')?.remove(); const t = el('div', 'ed-toast', text); t.setAttribute('role', 'status');
      if (undo) { const b = el('button', '', 'Undo'); b.type = 'button'; b.addEventListener('click', async () => { try { await ask('undo'); sessionStorage.setItem('ed.y', scrollY); location.reload(); } catch (e) { toast(e.message); } }); t.append(b); }
      document.body.append(t); setTimeout(() => t.remove(), undo ? 9000 : 12000);
    }
    const chip = el('label', 'ed-chip'), box = el('input'); box.type = 'checkbox'; box.checked = sessionStorage.getItem('ed.showall') === '1';
    chip.append(box, 'Show hidden answers'); chip.title = 'Shows answers and results students see only after they finish, so you can edit them.'; document.body.append(chip);
    box.addEventListener('change', () => { sessionStorage.setItem('ed.showall', box.checked ? '1' : '0'); show(box.checked); });

    // After a save, come back to the same spot and offer Undo.
    const back = JSON.parse(sessionStorage.getItem('ed.back') || 'null'), y = sessionStorage.getItem('ed.y'); sessionStorage.removeItem('ed.back'); sessionStorage.removeItem('ed.y');
    if (back || y) {
      history.scrollRestoration = 'manual';
      const go = () => { if (y) return scrollTo(0, +y); const t = partFor(back.id); if (t) { const vis = t.getClientRects().length ? t : t.closest('.tryit') || t; scrollBy({ top: vis.getBoundingClientRect().top - back.top, behavior: 'instant' }); } };
      let moved = false; for (const ev of ['wheel', 'keydown', 'mousedown', 'touchstart']) addEventListener(ev, () => { moved = true; }, { once: true });
      for (const ms of [0, 150, 500, 1100]) setTimeout(() => moved || go(), ms); setTimeout(() => { history.scrollRestoration = 'auto'; }, 1500);
      toast(back ? 'Saved.' : 'Undone.', !!back);
    }
    const check = async () => { try { const s = await ask('status'); if (s.trouble) toast(s.trouble); } catch { /* shown when saving */ } };
    if (back || y) setTimeout(check, 25000); else check();
  });
})();
