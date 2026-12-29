// cmeditor.js — the one SQL editor on the site.
//
// Everything page-independent about the editor lives here, the way pgengine.js owns the
// database and schema.js owns the diagram. lab.js, db.js and sandbox.js all mount through
// this, so there is exactly one editor configuration to reason about.
//
// **It deliberately presents a textarea-shaped surface.** `value`, `selectionStart`,
// `selectionEnd`, `setSelectionRange()`, `focus()` and `addEventListener('input', …)` all
// behave the way the three call sites already expected from the <textarea> they used to
// hold, so swapping the editor in was a one-line change in each of them rather than a
// rewrite of code that was working. Anything CodeMirror adds beyond that surface —
// completions, error markers — is opt-in through the extra methods at the bottom.
//
// The bundle is vendored (see vendor/codemirror/README.md): one file, no CDN, no build
// step for anyone loading the site, and no chance of two copies of @codemirror/state
// meeting each other, which is CM6's classic runtime failure.

import {
  EditorView, basicSetup, keymap, EditorState, Prec,
  sql, PostgreSQL, autocompletion, acceptCompletion, linter, lintGutter, forceLinting,
  HighlightStyle, syntaxHighlighting, tags
// ?v= is a CACHE BUSTER and is load-bearing. firebase.json serves vendor/** with
// `immutable, max-age=31536000`, which is correct for a pinned dependency but lethal when
// the same path is re-vendored: a browser that has the old bundle keeps it for a YEAR and
// never asks again. [measured 2026-09-01] exactly that happened — a corrected bundle was
// deployed and the live page went on running the previous one.
// **Bump this number every time vendor/codemirror/codemirror.bundle.js is rebuilt.**
// See vendor/codemirror/README.md.
} from './codemirror.bundle.js?v=4';

// ---------------------------------------------------------------- syntax colours
// basicSetup ships CodeMirror's own highlight style, with fixed colours of its choosing.
// The editor is given the site's palette instead — the same tokens the static
// `pre.codeblock` renders through .k/.t/.c — so the highlighted block and the editable box
// agree, which is the whole point of having replaced the textarea.
//
// **Every colour here is a var(), and that is the requirement, not a preference.** The
// code surfaces are light by default and dark by choice (Settings ▸ Appearance ▸ Code
// blocks, which stamps data-code-theme — see theme.css). A hard-coded hex would be correct
// on exactly one of those two grounds and unreadable on the other. Strings, function names
// and invalid input needed tokens of their own for this; theme.css defines --code-str,
// --code-fn and --code-invalid in both blocks for that reason.
//
// It must also be near-exhaustive rather than just the tokens that have variables:
// basicSetup registers its style with `{fallback: true}`, so any tag left unstyled here
// keeps CodeMirror's colour and stops following the theme at all.
const sqlHighlight = HighlightStyle.define([
  { tag: tags.keyword,                              color: 'var(--kw)' },
  { tag: [tags.controlKeyword, tags.moduleKeyword], color: 'var(--kw)' },
  { tag: [tags.operator, tags.operatorKeyword],     color: 'var(--kw)' },
  { tag: [tags.typeName, tags.standard(tags.typeName)], color: 'var(--type)' },
  { tag: [tags.bool, tags.null, tags.atom],         color: 'var(--type)' },
  { tag: tags.number,                               color: 'var(--type)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--comment)', fontStyle: 'italic' },
  { tag: [tags.string, tags.special(tags.string)],  color: 'var(--code-str)' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: 'var(--code-fn)' },
  { tag: [tags.variableName, tags.propertyName, tags.attributeName], color: 'var(--ink-code)' },
  { tag: [tags.punctuation, tags.separator, tags.bracket, tags.paren], color: 'var(--ink-code)' },
  { tag: tags.invalid,                              color: 'var(--code-invalid)' }
]);

// ---------------------------------------------------------------- styling
// Injected from here rather than added to theme.css on purpose: theme.css is a *copy* of
// ../../themes/bento-ide/web/theme.css (see AGENTS.md), so anything written into it is
// lost the next time the theme is re-copied. The editor owns its own appearance, in the
// one file that owns the editor. Theme tokens only, so it follows light/dark like
// everything else.
let stylesInjected = false;
function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const css = `
    /* schema-click feedback: a one-pass wash over the text a click just inserted */
    .cm-flash { position: absolute; pointer-events: none; border-radius: 3px;
                background: var(--accent, #7bdcb5); opacity: .55;
                animation: cm-flash-out .6s ease-out forwards; }
    @keyframes cm-flash-out { from { opacity: .55; } to { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .cm-flash { animation: none; opacity: 0; } }

    .cmhost { background: var(--editor); border: 1px solid var(--editor-line);
              border-radius: var(--radius); overflow: hidden; }
    .cmhost .cm-editor { background: transparent; color: var(--ink-code); }
    .cmhost .cm-editor.cm-focused { outline: 2px solid var(--accent); outline-offset: -1px; }
    .cmhost .cm-scroller { font-family: ui-monospace, Consolas, monospace;
                           font-size: var(--text-sm); line-height: 1.6; }
    .cmhost .cm-content { padding: var(--s3) 0; caret-color: var(--accent); }
    .cmhost .cm-gutters { background: transparent; border-right: 1px solid var(--editor-line);
                          color: var(--muted); }
    .cmhost .cm-activeLine,
    .cmhost .cm-activeLineGutter { background: rgba(127,127,127,.09); }
    .cmhost .cm-selectionBackground,
    .cmhost .cm-content ::selection { background: rgba(127,127,127,.28) !important; }
    .cmhost .cm-tooltip { background: var(--tile); color: var(--ink);
                          border: 1px solid var(--rule); border-radius: var(--radius); }
    .cmhost .cm-tooltip-autocomplete ul li[aria-selected] { background: var(--accent); color: #06281c; }
    /* The lab's phone rule hid .sqlbox below 881px; the editor keeps that contract. */
    @media (max-width: 880px) { .tryit .cmhost { display: none; } }
  `;
  const el = document.createElement('style');
  el.dataset.from = 'cmeditor.js';
  el.textContent = css;
  document.head.append(el);
}

// ---------------------------------------------------------------- shared schema
// Completion is fed from the database the student is actually looking at, not a static
// keyword list — so after `CREATE TABLE memory (...)` the editor offers `memory` and its
// columns. schema.js already reads exactly these rows from pg_catalog after every run for
// the diagram, so it publishes them here on the way past and all three pages get this for
// free. One writer, many readers.
// Object.create(null), not {} -- these keys are table names the student chooses, and a
// plain object already has some. `next['constructor'] ||= []` finds Object.prototype's
// constructor, which is truthy, so the ||= never assigns and .push throws. That is not
// hypothetical: the Formula 1 sample database has a table called `constructor`, and it
// took the whole schema diagram down with it -- syncSchema() calls publishSchema() on
// its way past, so the throw happened before the ERD was ever drawn. `toString`,
// `valueOf` and `__proto__` are the same trap for anyone typing CREATE TABLE.
let SHARED_SCHEMA = Object.create(null);

/** Called by schema.js with its pg_catalog rows: [{tbl, col}, ...]. */
export function publishSchema(cols) {
  const next = Object.create(null);
  for (const r of cols || []) (next[r.tbl] ||= []).push(r.col);
  SHARED_SCHEMA = next;
}

export function clearPublishedSchema() { SHARED_SCHEMA = Object.create(null); }

function schemaCompletions(ctx) {
  const word = ctx.matchBefore(/[\w"]*/);
  if (!word || (word.from === word.to && !ctx.explicit)) return null;
  const options = [];
  for (const [tbl, cols] of Object.entries(SHARED_SCHEMA)) {
    options.push({ label: tbl, type: 'class', detail: 'table', boost: 2 });
    for (const c of cols) options.push({ label: c, type: 'property', detail: tbl });
  }
  if (!options.length) return null;
  return { from: word.from, options, validFor: /^[\w"]*$/ };
}

// ---------------------------------------------------------------- the editor
/**
 * @param {object}   o
 * @param {string}   o.doc          initial text
 * @param {string}   o.ariaLabel    accessible name for the editing surface
 * @param {function} o.onRun        called for ctrl/cmd+enter
 * @param {number}   o.maxHeightEm  cap the editor's height; it scrolls past that
 */
export function createEditor(o = {}) {
  injectStyles();
  const host = document.createElement('div');
  host.className = 'cmhost';
  host.style.position = 'relative';   // positioning context for flashRange()'s overlay

  // Per-editor error state, read by the linter below. Postgres reports a 1-based
  // character offset on most syntax errors; turning that into a mark at the character
  // beats printing a message under the box and leaving the student to count.
  let diag = null;

  // delay: 0 because this linter never computes anything — it just reports the error the
  // last run already returned. The default 750 ms debounce exists for linters that parse.
  const pgLinter = linter(view => {
    if (!diag || diag.position == null) return [];
    const doc = view.state.doc;
    const at = Math.min(Math.max(diag.position - 1, 0), doc.length);
    const line = doc.lineAt(at);
    return [{ from: at, to: Math.max(at + 1, line.to), severity: 'error', message: diag.message }];
  }, { delay: 0 });

  const runKey = Prec.highest(keymap.of([{
    key: 'Mod-Enter',
    preventDefault: true,
    run: () => { if (o.onRun) o.onRun(); return true; }
  }]));

  // Tab accepts the highlighted completion. acceptCompletion returns false when the
  // tooltip is closed or nothing is selected, and a false `run` does not preventDefault --
  // so Tab still moves focus out of the editor, which is the only way a keyboard user
  // leaves it. Prec.highest for the same reason runKey is: ahead of basicSetup.
  const tabKey = Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }]));

  const listeners = { input: [] };
  const notify = () => { for (const fn of listeners.input) { try { fn(); } catch (e) { /* a bad listener must not stop the editor */ } } };

  const view = new EditorView({
    doc: o.doc || '',
    parent: host,
    extensions: [
      basicSetup,
      // Prec.high so it beats basicSetup's bundled light style outright, rather than
      // relying on the two being consulted in the order they happen to be listed.
      Prec.high(syntaxHighlighting(sqlHighlight)),
      sql({ dialect: PostgreSQL }),
      autocompletion({ override: [schemaCompletions] }),
      lintGutter(),
      pgLinter,
      runKey,
      tabKey,
      EditorView.updateListener.of(u => { if (u.docChanged) notify(); }),
      EditorView.contentAttributes.of({ 'aria-label': o.ariaLabel || 'SQL editor' }),
      EditorView.theme({
        '&': { maxHeight: (o.maxHeightEm || 26) + 'em' },
        '.cm-scroller': { overflow: 'auto' }
      })
    ]
  });

  const setValue = v => view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: v ?? '' }
  });

  // The textarea-shaped surface the call sites were written against.
  const handle = {
    el: host,
    view,

    get value() { return view.state.doc.toString(); },
    set value(v) { setValue(v); },

    get selectionStart() { return view.state.selection.main.from; },
    get selectionEnd()   { return view.state.selection.main.to; },
    // Writable, because sandbox.js moves the caret with `ta.selectionStart =
    // ta.selectionEnd = n` after inserting an example. Assigning either one collapses
    // the selection to that offset, which is what that idiom means.
    set selectionStart(v) { handle.setSelectionRange(v, v); },
    set selectionEnd(v)   { handle.setSelectionRange(v, v); },

    // db.js scrolls the box back to the top after loading a step into it.
    get scrollTop() { return view.scrollDOM.scrollTop; },
    set scrollTop(v) { view.scrollDOM.scrollTop = v; },

    setSelectionRange(from, to) {
      const max = view.state.doc.length;
      const a = Math.min(Math.max(from | 0, 0), max);
      const b = Math.min(Math.max((to ?? from) | 0, 0), max);
      view.dispatch({ selection: { anchor: a, head: b }, scrollIntoView: true });
    },

    focus() { view.focus(); },

    // Only 'input' is real. The call sites' ctrl+enter handlers are replaced by onRun,
    // because a keymap inside CodeMirror is the thing that actually sees those keys.
    addEventListener(type, fn) { if (type === 'input' && typeof fn === 'function') listeners.input.push(fn); },

    /**
     * Mark the character Postgres objected to. Pass null to clear.
     *
     * **Dormant on this site, and it is not a bug in this file.** Postgres reports a
     * 1-based `position` on most syntax errors, but pgengine.js runs PGlite inside a Web
     * Worker (pglite-worker.js) so that a runaway query costs the worker and not the tab.
     * An Error crossing a worker boundary is structured-cloned, and structured clone keeps
     * only the standard fields — **[measured 2026-08-31] the error that reaches the page
     * has exactly `stack` and `message`; `position` is gone.** With no offset there is
     * nothing to point at, so this no-ops and the run's message renders as it always has.
     *
     * Left wired on purpose: the moment a position does arrive — PGlite forwarding the
     * field, or a caller with an in-page database rather than a worker — the marker starts
     * working with no change here. __editor-compare.html is exactly that case: it
     * constructs PGlite directly, so its squiggle is real. Do not "fix" this by patching
     * vendored PGlite, and do not take the worker out; the worker is the only way to stop
     * a runaway query (statement_timeout never fires — see AGENTS.md).
     */
    setError(e) {
      diag = (e && e.position != null) ? { message: e.message || 'error', position: Number(e.position) } : null;
      // forceLinting, not an empty dispatch: CodeMirror's linter re-runs on *document*
      // changes, and pressing Run changes nothing about the document. An empty
      // transaction is silently ignored.
      forceLinting(view);
    },
    clearError() { handle.setError(null); },

    /**
     * Flash a range of the document once, ~600ms. This is the other half of the
     * schema diagram's click feedback: the diagram acknowledges the click, and the
     * text that appeared as a result says which part of the statement is new.
     *
     * An overlay rather than a CodeMirror decoration on purpose -- the vendored
     * bundle exports only what the editor already needed, and Decoration/StateField
     * are not among them. Re-vendoring the bundle and bumping its cache-buster is a
     * lot of risk for a highlight. This touches nothing in the document, so the
     * worst case if coordsAtPos returns null (position scrolled out of the rendered
     * viewport) is that no flash appears.
     */
    flashRange(from, to) {
      try {
        const a = view.coordsAtPos(Math.max(0, from));
        const b = view.coordsAtPos(Math.min(view.state.doc.length, to));
        if (!a || !b) return;
        const box = host.getBoundingClientRect();
        const left = Math.min(a.left, b.left) - box.left;
        const mark = document.createElement('div');
        mark.className = 'cm-flash';
        mark.style.left = left + 'px';
        mark.style.top = (a.top - box.top) + 'px';
        mark.style.width = Math.max(8, Math.max(a.right, b.right) - box.left - left) + 'px';
        mark.style.height = Math.max(b.bottom - a.top, 14) + 'px';
        host.append(mark);
        setTimeout(() => mark.remove(), 700);
      } catch (e) { /* geometry unavailable; the diagram's own flash still fired */ }
    },

    destroy() { view.destroy(); }
  };

  return handle;
}

/**
 * Replace an existing <textarea> with an editor, keeping its id, and return the handle.
 * db.js and sandbox.js both find their box with getElementById('sql'); this lets that
 * single line keep working while everything downstream of it stays untouched.
 */
export function attachEditor(ta, o = {}) {
  const handle = createEditor({ doc: o.doc != null ? o.doc : ta.value, ...o });
  if (ta.id) handle.el.id = ta.id;
  ta.replaceWith(handle.el);
  return handle;
}
