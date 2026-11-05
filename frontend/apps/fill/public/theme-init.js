// İlk boyamadan önce temayı kur (titreme önleyici). Ayrı dosya: üretim CSP'si satır içi
// betiğe izin vermez, self-hosted betik verir. Mantık packages/ui/theme.ts ile aynı olmalı.
(function () {
  try {
    var v = localStorage.getItem('anket-theme');
    var pref = v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
    var dark = pref === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : pref === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
