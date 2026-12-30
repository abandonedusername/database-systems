// Puts a "Sandbox" button in the chapter's top bar. It opens images/sandbox.html full screen
// over the page. The sandbox loads on the first click, then stays loaded while the chapter is
// open, so closing and reopening it keeps the student's tables. Every chapter ends with this file.
// Narrow screens don't get the button: like the chapter's exercises, it needs a computer.
const page = new URL('sandbox.html', import.meta.url).href;
const css = document.createElement('style');
css.textContent = `
.entry-header:has(.sandbox-open) { opacity: 1; }
.sandbox-open, .sandbox-bar button { flex: none; padding: .25rem .8rem; border: 2px solid #1b2a4a; border-radius: 6px; background: #1b2a4a; color: #fff; font: 600 14px/1.5 "Segoe UI", system-ui, sans-serif; cursor: pointer; }
.sandbox-open { margin: 0 .5rem; }
.sandbox-open:hover, .sandbox-bar button:hover { background: #2c426f; }
.sandbox-open:focus-visible, .sandbox-bar :focus-visible { outline: 3px solid #f0b429; outline-offset: 2px; }
.sandbox-full { width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: #fff; }
.sandbox-full[open] { display: flex; flex-direction: column; }
.sandbox-bar { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 1.2rem; padding: .4rem 1rem; background: #1b2a4a; font: 14px/1.5 "Segoe UI", system-ui, sans-serif; }
.sandbox-bar a { color: #fff; }
.sandbox-bar button { background: #fff; color: #1b2a4a; }
.sandbox-bar button:hover { background: #dce0e7; }
.sandbox-full iframe { flex: 1; width: 100%; border: 0; }
html:has(.sandbox-full[open]) { overflow: hidden; }
@media (max-width: 880px) { .sandbox-open { display: none; } }
@media print { .sandbox-open { display: none; } }`;
document.head.append(css);

const button = document.createElement('button');
button.type = 'button'; button.className = 'sandbox-open'; button.textContent = 'Sandbox';
button.title = 'Open a practice database without leaving this page';
const header = document.querySelector('.entry-header');
header?.insertBefore(button, header.querySelector('.login-button'));

let full = null;
button.addEventListener('click', () => {
  if (!full) {
    full = document.createElement('dialog'); full.className = 'sandbox-full'; full.setAttribute('aria-label', 'SQL Sandbox');
    full.innerHTML = '<div class="sandbox-bar"><a target="_blank" rel="noopener">Open in a new tab</a><button type="button">Back to the chapter</button></div><iframe title="SQL Sandbox" allow="clipboard-write"></iframe>';
    full.querySelector('a').href = page; full.querySelector('iframe').src = page;
    full.querySelector('button').addEventListener('click', () => full.close());
    document.body.append(full);
  }
  full.showModal();
});
