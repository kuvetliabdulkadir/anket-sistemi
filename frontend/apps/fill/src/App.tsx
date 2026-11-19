// Adrese göre ne açılacağına karar verir. Üretimde uygulama panelle AYNI alan adında /f/ altında
// yayınlanır (karar 18 Kasım); geliştirmede kökte. Bu yüzden baştaki /f öneki yok sayılır.
//   /{token}     → SMS/WhatsApp linki: doldurma akışı. Token okununca adres çubuğundan ve
//                  geçmişten silinir, sekme belleğinde (sessionStorage) tutulur: sayfa yenilenince
//                  anket yine açılır ama link ekranda, geçmişte ve ekran görüntüsünde kalmaz.
//   /p/{kod}     → portaldan gelen tek kullanımlık kod: token'a çevrilir, kod adresten silinir
//   /onizleme    → panel editöründeki önizleme (anket postMessage ile gelir, hiçbir şey kaydedilmez)
//   / veya /tanitim → (yalnız tanıtımda) senaryo sayfası
import { useEffect, useRef, useState } from 'react';
import { ApiError, fillApi, isValidTokenFormat } from '@anket/api';
import { DEMO } from './config';
import { DemoPage } from './DemoPage';
import { FillFlow } from './flow/FillFlow';
import { PreviewEntry } from './flow/PreviewEntry';
import { StatusScreen, type StatusKind } from './screens/StatusScreen';

/** Sekme belleğindeki link anahtarı (yalnız bu sekmede; sekme kapanınca silinir). */
const TOKEN_ANAHTARI = 'anket_fill_token';

/** Uygulamanın kök adresi (Vite taban yolu: geliştirmede "/", üretimde "/f/"). */
const KOK = import.meta.env.BASE_URL;

function saklananToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_ANAHTARI);
  } catch {
    return null; // gizli pencere / engelli depolama
  }
}

/** Token'ı adres çubuğundan siler; yenilemede kullanılmak üzere sekme belleğine yazar. */
function tokenGizle(token: string): void {
  try {
    sessionStorage.setItem(TOKEN_ANAHTARI, token);
    history.replaceState(null, '', KOK);
  } catch {
    // Depolama yoksa adres değişmez: yenilemede anket açılabilsin diye link adreste kalır
  }
}

export function App() {
  // Baştaki /f öneki (üretim) ve sondaki eğik çizgiler atılır
  const path = decodeURIComponent(location.pathname).replace(/^\/f(?=\/|$)/, '').replace(/\/+$/, '');

  // Portal kodu
  const portalMatch = path.match(/^\/p\/([^/]+)$/);
  if (portalMatch) return <PortalEntry code={portalMatch[1]} />;

  if (path === '/onizleme') return <PreviewEntry />;

  const adresteki = path.slice(1);
  if (adresteki === 'tanitim') return DEMO ? <DemoPage /> : <StatusScreen kind="invalid" />;
  // Adreste token yoksa: bu sekmede önce açılmış (sonra adresten silinmiş) link
  const token = adresteki || saklananToken();
  if (!token) return DEMO ? <DemoPage /> : <StatusScreen kind="invalid" />;

  // Biçimi bozuk token sunucuya hiç gönderilmez (güvenlik 11.1)
  if (!isValidTokenFormat(token)) return <StatusScreen kind="invalid" />;
  // Tanıtım senaryo linkleri adreste kalır (senaryo sayfasına geri dönülebilsin)
  if (adresteki && !(DEMO && adresteki.startsWith('demo-'))) tokenGizle(adresteki);
  return <FillFlow token={token} />;
}

/** Portal kodunu doldurma token'ına çevirir; kod adres çubuğunda kalmaz */
function PortalEntry({ code }: { code: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState<StatusKind | null>(null);
  // Kod tek kullanımlık: React geliştirme modunda efekti iki kez çalıştırsa da yalnız bir kez gönderilir
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    // Kodu hemen adresten sil (geçmişe ve yer imine kalmasın)
    history.replaceState(null, '', KOK);
    if (!isValidTokenFormat(code)) {
      setFailed('invalid');
      return;
    }
    fillApi
      .exchange(code)
      .then((r) => setToken(r.token))
      .catch((e) => {
        // Kullanılmış / süresi dolmuş kod: kişiye portaldan yeniden açmasını söyle
        if (e instanceof ApiError && (e.code === 'CODE_USED' || e.code === 'CODE_EXPIRED')) setFailed('portal_link');
        else if (e instanceof ApiError && e.status === 0) setFailed('network');
        else setFailed('invalid');
      });
  }, [code]);

  if (failed) return <StatusScreen kind={failed} />;
  if (!token) return <div className="fill-page" />;
  return <FillFlow token={token} />;
}
