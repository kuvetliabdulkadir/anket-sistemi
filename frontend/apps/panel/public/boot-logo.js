// Açılış ekranı (index.html, React yüklenmeden önce): kurum logosunu gösterir. Sekme ikonu da kurum logosu olur.
// Hız için sunucuyu beklemeden son bilinen duruma göre hemen başlar (brand.ts'nin sakladığı "anket:logo-var":
// 0 logo yok, 1 logo var, 2 koyu logo da var). Kayıt yoksa (ilk açılış) amblemle başlar.
// Gerçek marka için /api/branding'e sorar. Sahte marka isteğini React, MSW hazır olunca yapar.
// Ayrı dosya: üretim CSP'si satır içi betiğe izin vermez. React aynı işi BrandLogo ile sürdürür.
(function () {
  var img = document.getElementById('boot-logo');
  if (!img) return;
  var koyuTema = document.documentElement.dataset.theme === 'dark';
  var ikon = document.querySelector('link[rel="icon"]');
  var goster = function () { img.style.visibility = 'visible'; };
  img.onload = function () {
    goster();
    if (!ikon) return;
    if (img.src.indexOf('/api/branding/logo') !== -1) { ikon.setAttribute('href', img.src); ikon.removeAttribute('type'); }
    else if (koyuTema) ikon.setAttribute('href', '/anket-mark-dark.svg');
  };
  img.onerror = function () { img.onerror = null; img.src = '/anket-mark.svg'; };

  /** Duruma göre görsel adresi (0/1/2, yukarıdaki gibi) */
  var adres = function (d) { return d === '0' ? '/anket-mark.svg' : d === '2' && koyuTema ? '/api/branding/logo-dark' : '/api/branding/logo'; };
  var saklanan = null;
  var markaMock = document.currentScript.hasAttribute('data-mock-branding');
  setTimeout(goster, 1500); // Yavaş bağlantıda boş ekran kalmasın.
  if (markaMock) {
    img.src = adres('0');
    return;
  }
  try { saklanan = localStorage.getItem('anket:logo-var'); } catch (e) { /* gizli sekme */ }
  img.src = adres(saklanan || '0');

  fetch('/api/branding', { credentials: 'same-origin' })
    .then(function (r) { return r.ok ? r.json() : {}; })
    .catch(function () { return {}; })
    .then(function (b) {
      if (typeof b.hasLogo !== 'boolean') return;
      var d = b.hasLogo ? (b.hasLogoDark === true ? '2' : '1') : '0';
      var yeni = adres(d);
      if (img.getAttribute('src') !== yeni) img.src = yeni;
    });
})();
