// Apply the saved theme before first paint so the page never flashes the wrong colors.
// The app saves the choice under this key in useTheme.
(function () {
  var mode = 'system';
  try { mode = localStorage.getItem('milaboard-theme-mode') || 'system'; } catch (e) { /* Storage can be unavailable in restricted contexts. */ }
  var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.classList.toggle('light', !dark);
})();
