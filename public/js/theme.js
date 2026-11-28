// Loaded in <head> (not a module) so the right theme is set before the first paint. The CSP forbids inline scripts.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('sh_theme'); } catch (e) { /* storage is optional */ }
  var system = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = saved === 'light' || saved === 'dark' ? saved : system;
})();
