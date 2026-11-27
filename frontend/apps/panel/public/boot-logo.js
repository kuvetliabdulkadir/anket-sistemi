// Açılış ekranı (index.html, React yüklenmeden önce): kurum logosunu sunucudan ister.
// Logo yoksa (404) ya da açılamazsa nötr ikon görünür. Sekme ikonu da kurum logosu olur.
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
  img.src = '/api/branding/logo';
  // Yavaş bağlantıda boş ekran kalmasın
  setTimeout(goster, 1500);
})();
