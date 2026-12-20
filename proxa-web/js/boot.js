// Runs before the app (a classic script, so the Content-Security-Policy can forbid inline script):
// applies the saved theme without a flash, and shows an error instead of a blank page if the app never starts.
document.documentElement.dataset.theme = localStorage.getItem('proxa-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const showStartupError = m => {
  const a = document.getElementById('auth');
  if (!a || !document.querySelector('.app')?.hidden || a.children.length) return;   // the app is running: it shows its own errors
  a.hidden = false;
  a.innerHTML = '<div class="banner bad" style="margin:20px">Proxa failed to start: ' + String(m).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</div>';
};
addEventListener('error', e => showStartupError(e.message + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '')));
addEventListener('unhandledrejection', e => showStartupError(e.reason?.message || e.reason));
