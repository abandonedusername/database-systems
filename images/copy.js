// The Copy button on each exercise's SQL (shown on phones, where there is no editor).
for (const btn of document.querySelectorAll('.is302 .copy-btn')) btn.addEventListener('click', async () => {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(btn.closest('.codewrap').querySelector('.codeblock').textContent.trim()); btn.textContent = 'Copied!'; }
  catch { btn.textContent = 'Copy failed'; }
  setTimeout(() => { btn.textContent = label; }, 1500);
});
