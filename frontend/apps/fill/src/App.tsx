// Adrese göre ne açılacağına karar verir:
//   /{token}     → SMS/WhatsApp linki: doldurma akışı
//   /p/{kod}     → portaldan gelen tek kullanımlık kod: token'a çevrilir, kod adresten silinir
//   /onizleme    → panel editöründeki önizleme (anket postMessage ile gelir, hiçbir şey kaydedilmez)
//   / veya /tanitim → (yalnız tanıtımda) senaryo sayfası
import { useEffect, useRef, useState } from 'react';
import { ApiError, fillApi, isValidTokenFormat } from '@anket/api';
import { DemoPage } from './DemoPage';
import { FillFlow } from './flow/FillFlow';
import { PreviewEntry } from './flow/PreviewEntry';
import { StatusScreen, type StatusKind } from './screens/StatusScreen';

const DEMO = import.meta.env.VITE_DEMO !== 'false';

export function App() {
  const path = decodeURIComponent(location.pathname).replace(/\/+$/, '');

  // Portal kodu
  const portalMatch = path.match(/^\/p\/([^/]+)$/);
  if (portalMatch) return <PortalEntry code={portalMatch[1]} />;

  if (path === '/onizleme') return <PreviewEntry />;

  const token = path.slice(1);
  if (!token || token === 'tanitim') return DEMO ? <DemoPage /> : <StatusScreen kind="invalid" />;

  // Biçimi bozuk token sunucuya hiç gönderilmez (güvenlik 11.1)
  if (!isValidTokenFormat(token)) return <StatusScreen kind="invalid" />;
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
    history.replaceState(null, '', '/');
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
