/* Classic script (not a module) in <head>, before any stylesheet/module: applies the saved skin before first paint.
   The app's CSP has script-src 'self', so an inline <script> would be blocked; this file is served from public/ (same origin).
   Registry must match src/ui/logic/skin.ts (unit test checks both). No JS / storage blocked / unknown value → classic (no attribute). */
(function () {
  var SKINS = ['classic', 'pixel'];
  var skin = 'classic';
  try {
    var v = localStorage.getItem('eoo-theme');
    if (SKINS.indexOf(v) >= 0) skin = v;
  } catch (e) { /* storage blocked → classic */ }
  if (skin !== 'classic') document.documentElement.setAttribute('data-skin', skin);
  // theme-color per skin (static metas in index.html are the classic colours, so no JS → classic)
  var THEME_COLOR = { classic: { light: '#F6F1E7', dark: '#14161C' }, pixel: { light: '#E8EDF6', dark: '#0D1426' } };
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) {
    var dark = (metas[i].getAttribute('media') || '').indexOf('dark') >= 0;
    metas[i].setAttribute('content', THEME_COLOR[skin][dark ? 'dark' : 'light']);
  }
})();
