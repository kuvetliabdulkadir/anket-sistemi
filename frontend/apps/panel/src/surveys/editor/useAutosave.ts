// Otomatik kayıt (tasarım 5.1 Durumlar): değişiklikten ~0,8 sn sonra taslağın tamamı kaydedilir.
// Kaydedilemezse değişiklik bellekte kalır ve 5 sn'de bir yeniden denenir.
// Sunucu 409 (başkası kaydetti) derse kayıt durur; ekran "son hali yükle / benimkini yine de kaydet" diye sorar.
// Kimsenin değişikliği habersiz silinmez.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, surveysApi, type DraftContent } from '@anket/api';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

const DEBOUNCE_MS = 800;
const RETRY_MS = 5000;

export function useAutosave(id: string, content: DraftContent | null, initialEtag: string, enabled: boolean) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const etag = useRef(initialEtag);
  const latest = useRef(content); // kaydedilecek son içerik
  const version = useRef(0); // her değişiklikte artar
  const savedVersion = useRef(0); // son başarıyla kaydedilen
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopped = useRef(false); // çakışmada durur

  /** Kaydeder; başarılıysa (veya kaydedilecek bir şey yoksa) true döner */
  const save = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (inFlight.current || stopped.current || !latest.current) return false;
    if (version.current === savedVersion.current) return true;
    inFlight.current = true;
    const v = version.current;
    setStatus('saving');
    let ok = false;
    try {
      const res = await surveysApi.saveDraft(id, latest.current, etag.current);
      etag.current = res.etag;
      savedVersion.current = v;
      setSavedAt(res.savedAt);
      setStatus('saved');
      ok = true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // Başkası kaydetmiş: kayıt durur, buradaki hal bellekte kalır; kullanıcı ya son hali yükler ya da üzerine yazar
        stopped.current = true;
        setStatus('conflict');
      } else {
        setStatus('error');
        timer.current = setTimeout(save, RETRY_MS);
      }
    } finally {
      inFlight.current = false;
    }
    // Kayıt sürerken yeni değişiklik olduysa onu da kaydet
    if (ok && version.current !== savedVersion.current) {
      timer.current = setTimeout(save, DEBOUNCE_MS);
    }
    return ok;
  }, [id]);

  // İçerik değişince sayaç artar ve kayıt zamanlanır (ilk yükleme sayılmaz)
  const first = useRef(true);
  useEffect(() => {
    latest.current = content;
    if (!content) return;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!enabled) return;
    version.current++;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, DEBOUNCE_MS);
  }, [content, enabled, save]);

  // Sayfadan çıkınca bekleyen zamanlayıcıyı temizle (tarayıcının "site yeniden yüklensin mi" uyarısı kullanılmaz)
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Ctrl+S: beklemeden kaydet */
  const flush = useCallback(() => save(), [save]);

  /** Sunucudaki son hal yüklendi (çakışma sonrası veya yeni sürüm): sayaçları sıfırla */
  const reset = useCallback((newEtag: string) => {
    etag.current = newEtag;
    stopped.current = false;
    first.current = true;
    version.current = 0;
    savedVersion.current = 0;
    clearTimeout(timer.current);
    setStatus('idle');
  }, []);

  /** Çakışmada "benimkini yine de kaydet": sunucudaki son sürümün etag'i alınır, buradaki hal onun üzerine yazılır */
  const overwrite = useCallback(async (): Promise<boolean> => {
    try {
      etag.current = (await surveysApi.get(id)).etag;
    } catch {
      setStatus('conflict');
      return false;
    }
    stopped.current = false;
    return save();
  }, [id, save]);

  const hasUnsaved = () => version.current !== savedVersion.current;

  /**
   * Kaydedilmemiş değişiklik kalmayana kadar bekler (şablon kaydı ve yayınlama sunucudaki son hali kullanır).
   * Kayıt başarısız olur veya çakışırsa false döner.
   */
  const ensureSaved = useCallback(async () => {
    for (let i = 0; i < 40 && !stopped.current; i++) {
      if (!hasUnsaved()) return true;
      if (inFlight.current) {
        await new Promise((r) => setTimeout(r, 150)); // süren kayıt bitsin
        continue;
      }
      if (!(await save())) return false; // kaydedilemedi
    }
    return !hasUnsaved();
  }, [save]);

  return { status, savedAt, flush, reset, overwrite, hasUnsaved, ensureSaved };
}
