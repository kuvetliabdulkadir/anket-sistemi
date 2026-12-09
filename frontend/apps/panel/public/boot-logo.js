// Açılış ekranı (index.html, React yüklenmeden önce): kurum logosunu sunucudan ister.
// Önce /api/branding'e sorar; hasLogo false ise logo istenmez (konsolda 404 olmasın), nötr ikon görünür. Sekme ikonu da kurum logosu olur.
// Ayrı dosya: üretim CSP'si satır içi betiğe izin vermez. React aynı işi BrandLogo ile sürdürür.
(function () {
  var img = document.getElementById('boot-logo');
  if (!img) return;
  var goster = function () { img.style.visibility = 'visible'; };
  img.onload = function () {
    goster();
    if (img.src.indexOf('/api/branding/logo') === -1) return;
    var ikon = document.querySelector('link[rel="icon"]');
    if (ikon) { ikon.setAttribute('href', img.src); ikon.removeAttribute('type'); }
  };
  img.onerror = function () { img.onerror = null; img.src = '/anket-mark.svg'; };
  fetch('/api/branding', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : {}; })
    .catch(function () { return {}; })
    .then(function (b) {
      // Koyu temada koyu logo yüklüyse o gösterilir (data-theme index.html'de önceden kurulur)
      var koyu = b.hasLogoDark === true && document.documentElement.dataset.theme === 'dark';
      img.src = b.hasLogo === false ? '/anket-mark.svg' : koyu ? '/api/branding/logo-dark' : '/api/branding/logo';
      // Logo yoksa koyu temada sekme ikonu amblemin açık renkli eşi olur (React sonra favicon.ts ile sürdürür)
      var ikon = document.querySelector('link[rel="icon"]');
      if (b.hasLogo === false && ikon && document.documentElement.dataset.theme === 'dark') ikon.setAttribute('href', '/anket-mark-dark.svg');
    });
  // Yavaş bağlantıda boş ekran kalmasın
  setTimeout(goster, 1500);
})();
