// Tek sekme kuralı: panel aynı tarayıcıda yalnız BİR sekmede kullanılır.
// Aynı sitenin sekmeleri BroadcastChannel ile haberleşir: yeni açılan sekme "ben aktifim" der,
// bunu duyan diğer sekmeler kendini pasife alır ("başka sekmede açık" ekranı). Pasif sekmede
// "Burada kullan" denirse o sekme aktif olur, öbürü pasife geçer.
// Farklı tarayıcı / bilgisayar arasındaki kural sunucudadır (tek oturum: yeni giriş eskisini kapatır).
import { useCallback, useEffect, useRef, useState } from 'react';

const KANAL = 'anket-panel-sekme';

export function useSingleTab(enabled: boolean) {
  const [passive, setPassive] = useState(false);
  // Sekmenin kimliği: kendi mesajını başkasınınkinden ayırmak için
  const id = useRef(`${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const kanal = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    // Eski tarayıcıda BroadcastChannel yoksa kural sessizce uygulanmaz (panel yine çalışır)
    if (!enabled || typeof BroadcastChannel === 'undefined') return;
    const k = new BroadcastChannel(KANAL);
    kanal.current = k;
    k.onmessage = (e: MessageEvent<{ type?: string; id?: string }>) => {
      if (e.data?.type === 'aktif' && e.data.id !== id.current) setPassive(true);
    };
    k.postMessage({ type: 'aktif', id: id.current });
    return () => {
      k.close();
      kanal.current = null;
    };
  }, [enabled]);

  /** Pasif sekmeyi yeniden aktif yapar; diğer sekmeler pasife geçer. */
  const takeOver = useCallback(() => {
    kanal.current?.postMessage({ type: 'aktif', id: id.current });
    setPassive(false);
  }, []);

  return { passive: enabled && passive, takeOver };
}
