// Adrese göre ne açılacağına karar verir. Üretimde uygulama panelle AYNI alan adında /f/ altında
// yayınlanır (karar 18 Kasım); geliştirmede kökte. Bu yüzden baştaki /f öneki yok sayılır.
//   /{token}     → SMS/WhatsApp linki: doldurma akışı. Token okununca adres çubuğundan ve
//                  geçmişten silinir, sekme belleğinde (sessionStorage) tutulur: sayfa yenilenince
//                  anket yine açılır ama link ekranda, geçmişte ve ekran görüntüsünde kalmaz.
//   /onizleme    → panel editöründeki önizleme (anket postMessage ile gelir, hiçbir şey kaydedilmez)
//   /abonelik/{token} → e-posta davetinden "abonelikten çık" sayfası (çok kanallı 4. adım)
//   / veya /tanitim → (yalnız tanıtımda) senaryo sayfası
import { isValidTokenFormat } from '@anket/api';
import { useSayfaBasligi } from '@anket/ui';
import { DEMO } from './config';
import { DemoPage } from './DemoPage';
import { FillFlow } from './flow/FillFlow';
import { PreviewEntry } from './flow/PreviewEntry';
import { StatusScreen } from './screens/StatusScreen';
import { UnsubscribeScreen } from './screens/UnsubscribeScreen';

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
  // Sekme başlığı "Şirket adı — Anket": anket adı yazılmaz (ortak cihazda gizlilik)
  useSayfaBasligi('Anket');
  // Baştaki /f öneki (üretim) ve sondaki eğik çizgiler atılır
  const path = decodeURIComponent(location.pathname).replace(/^\/f(?=\/|$)/, '').replace(/\/+$/, '');

  if (path === '/onizleme') return <PreviewEntry />;
  if (path.startsWith('/abonelik/')) return <UnsubscribeScreen token={path.slice('/abonelik/'.length)} />;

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
