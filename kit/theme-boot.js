/* Loaded synchronously in <head> by each app, with <script src="vendor/hub-kit/theme-boot.js"> placed before the stylesheets:
   sets data-theme on <html> before the first paint, so a dark page does not flash light while the (deferred) module scripts
   load. Same reading order as getTheme() in kit/prefs.js: the cookie hub_prefs, then localStorage hub.theme, then the device's
   preference, else light. Classic script (no import): the CSP forbids inline scripts, and modules would run too late. This is
   a copy of the Hub's src/theme-boot.js (the code must stay identical: tests/unit/theme-boot.test.js). */
(function () {
  var THEMES = ['light', 'dark'];
  var valid = function (value) { return THEMES.indexOf(value) >= 0 ? value : null; };
  var theme = null;
  try {
    var parts = (document.cookie || '').split(';');
    for (var i = 0; i < parts.length && !theme; i++) {
      var at = parts[i].indexOf('=');
      if (at < 0 || parts[i].slice(0, at).trim() !== 'hub_prefs') continue;
      theme = valid(JSON.parse(decodeURIComponent(parts[i].slice(at + 1).trim())).theme);
    }
  } catch (e) { /* unreadable cookie: next source */ }
  if (!theme) {
    try { theme = valid(localStorage.getItem('hub.theme')); } catch (e) { /* storage blocked */ }
  }
  if (!theme) {
    try { theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (e) { theme = 'light'; }
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
