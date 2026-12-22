// Fond choisi dans le menu, appliqué avant l'affichage. Sans choix, l'application suit le réglage du téléphone.
(function () {
  var c = { clair: '#fbfbfa', sombre: '#0b0b0b' }, m = document.querySelectorAll('meta[name=theme-color]'), d = Array.prototype.map.call(m, function (x) { return x.content; });
  window.poserTheme = function (t) { if (c[t]) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; m.forEach(function (x, i) { x.content = c[t] || d[i]; }); };
  try { window.poserTheme(localStorage.getItem('et-si-theme')); } catch (e) { }
})();
