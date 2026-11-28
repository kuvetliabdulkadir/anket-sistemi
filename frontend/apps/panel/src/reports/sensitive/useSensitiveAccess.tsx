// Hassas rapor isteklerinin ortak akışı (Faz 4, K6):
//   1. Bu rapor için geçerli gerekçe yoksa gerekçe penceresi açılır (5 dk bellekte tutulur).
//   2. İstek gerekçeyle gider. Sunucu 403 STEPUP_REQUIRED derse kod penceresi açılır,
//      kod doğrulanınca istek yeniden denenir.
//   3. Sunucu gerekçeyi reddederse (422) gerekçe silinir, pencere yeniden sorar.
//   4. run(..., { kod: true }) — ham indirme: bu sayfada son 5 dk içinde kod girilmediyse kod
//      penceresi sunucuya sormadan açılır (girişteki kod sayılmaz; sunucu da code_stepup_at ile denetler).
//   5. Kod penceresi kapatılırsa (kod girilmedi) gerekçe de silinir: kapılar yeniden "Gerekçe girip aç"
//      kartına döner, arkada sonsuz yükleniyor görünen boş ekran kalmaz. onCancel ile çağıran taraf
//      kendi penceresini/çekmecesini de kapatır (28 Kasım).
//
// Kullanım (tek seferlik işlem):
//   const access = useSensitiveAccess(surveyId);
//   access.run((j) => mutation.mutate(j));            // mutation.onError: access.handleError(err, tekrar)
//   {access.dialogs}
// Sorgularda gerekçe `access.justification`'dan okunur; hata useSensitiveQueryError ile yakalanır.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError } from '@anket/api';
import { StepUpDialog } from '../../components/StepUpDialog';
import { AccessReasonDialog } from './AccessReasonDialog';
import { abone, gecerliGerekce, gerekceKaydet, gerekceSil, kodKaydet, kodTaze } from './accessStore';

export interface SensitiveAccess {
  /** Bu rapor için geçerli gerekçe; yoksa null. */
  justification: string | null;
  /** Gerekçe varsa hemen, yoksa pencereden sonra çalıştırır. kod: true → bu sayfada taze kod yoksa önce kod sorar. */
  run: (action: (justification: string) => void, opts?: { kod?: boolean }) => void;
  /** Kod ya da gerekçe hatasını ele alır (true: ele alındı, kullanıcıya ayrıca hata gösterme).
   *  `again` geçerli gerekçeyle yeniden dener. */
  handleError: (err: unknown, again: (justification: string) => void) => boolean;
  dialogs: React.ReactNode;
}

export function useSensitiveAccess(surveyId: string, opts?: { onCancel?: () => void }): SensitiveAccess {
  const justification = useSyncExternalStore(abone, () => gecerliGerekce(surveyId));
  const [asking, setAsking] = useState(false);
  const [stepUp, setStepUp] = useState(false);
  const bekleyen = useRef<((j: string) => void) | null>(null);
  // Kod beklerken birden çok istek düşebilir (liste + çekmece): hepsi yeniden denenir
  const tekrar = useRef<((j: string) => void)[]>([]);

  const run = useCallback(
    (action: (j: string) => void, opts?: { kod?: boolean }) => {
      // Kod gerekiyorsa gerekçeden sonra kod penceresi açılır; kod doğrulanınca işlem çalışır
      const adim = (j: string) => {
        if (opts?.kod && !kodTaze(surveyId)) {
          tekrar.current.push(action);
          setStepUp(true);
        } else action(j);
      };
      const j = gecerliGerekce(surveyId);
      if (j) adim(j);
      else {
        bekleyen.current = adim;
        setAsking(true);
      }
    },
    [surveyId],
  );

  const handleError = useCallback(
    (err: unknown, again: (j: string) => void) => {
      if (!(err instanceof ApiError)) return false;
      if (err.code === 'STEPUP_REQUIRED') {
        tekrar.current.push(again);
        setStepUp(true);
        return true;
      }
      if (gerekceHatasi(err)) {
        gerekceSil(surveyId);
        bekleyen.current = again;
        setAsking(true);
        return true;
      }
      return false;
    },
    [surveyId],
  );

  const dialogs = (
    <>
      <AccessReasonDialog
        open={asking}
        onClose={() => {
          setAsking(false);
          bekleyen.current = null;
          opts?.onCancel?.();
        }}
        onSubmit={(j) => {
          gerekceKaydet(surveyId, j);
          setAsking(false);
          const p = bekleyen.current;
          bekleyen.current = null;
          p?.(j);
        }}
      />
      {/* Gerekçe zaten alındı: kod penceresi yalnız kodu sorar */}
      <StepUpDialog
        open={stepUp}
        askReason={false}
        onClose={() => {
          setStepUp(false);
          tekrar.current = [];
          gerekceSil(surveyId);
          opts?.onCancel?.();
        }}
        onDone={() => {
          setStepUp(false);
          kodKaydet(surveyId);
          const fs = tekrar.current;
          tekrar.current = [];
          // Kod girilirken gerekçe süresi dolduysa boş gider: sunucu 422 der, pencere yeniden sorar
          const j = gecerliGerekce(surveyId) ?? '';
          fs.forEach((f) => f(j));
        }}
      />
    </>
  );

  return { justification, run, handleError, dialogs };
}

/** Sorgu hatası kod/gerekçe hatasıysa pencereyi açar; kod doğrulanınca sorgu yeniden çekilir. */
export function useSensitiveQueryError(
  access: SensitiveAccess,
  error: unknown,
  refetch: () => void,
): boolean {
  const { handleError } = access;
  useEffect(() => {
    // Yalnız yeni hata geldiğinde çalışır (bağımlılık bilerek yalnız error)
    if (error) handleError(error, () => refetch());
  }, [error]);
  return kapiHatasi(error);
}

const gerekceHatasi = (err: ApiError) => err.status === 422 && !!err.fields?.justification;

/** Kod ya da gerekçe hatası mı (pencere açılır; ekranda ayrıca hata gösterilmez)? */
export function kapiHatasi(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'STEPUP_REQUIRED' || gerekceHatasi(err));
}

/** Kapı dışı hatalar için metin anahtarı: 2FA kurulu değilse ayrı açıklama. */
export function hassasHataAnahtari(err: unknown, varsayilan: string): string {
  return err instanceof ApiError && err.code === 'TOTP_REQUIRED' ? 'reports.access.totp' : varsayilan;
}
