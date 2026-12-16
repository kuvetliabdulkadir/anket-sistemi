// Önizleme (tasarım 5.4): tam ekran pencere, cihaz çerçevesi içinde GERÇEK doldurma uygulaması.
// Doldurma uygulamasının /onizleme sayfası çerçevede açılır; anket ona postMessage ile gönderilir.
// Mesajlar yalnız doldurma adresine gider ve yalnız oradan gelen kabul edilir. Cevaplar kaydedilmez.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './preview.css';
import { Eye, EyeOff, ListTree, Monitor, RotateCcw, Smartphone, X } from 'lucide-react';
import { isPreviewMessage, type Answers, type DraftContent, type PreviewMessage } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { isVisible, logicAnswers } from '@anket/survey-renderer';
import { Button } from '@anket/ui';
import { FILL_ORIGIN, FILL_URL } from '../../config';
import { allQuestions } from './ops';
import { toFillSurvey } from './toFillSurvey';

type Device = 'mobile' | 'desktop';
const SIZE: Record<Device, { w: number; h: number }> = {
  mobile: { w: 390, h: 844 },
  desktop: { w: 1280, h: 800 },
};

export function PreviewModal({ open, content, onClose }: { open: boolean; content: DraftContent; onClose: () => void }) {
  const { t } = useTranslation('panel');
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [device, setDevice] = useState<Device>('mobile');
  const [nonce, setNonce] = useState(1);
  const [answers, setAnswers] = useState<Answers>({});
  const [showList, setShowList] = useState(false);
  const [scale, setScale] = useState(1);

  // Tarayıcının <dialog> öğesi: Esc ile kapanır, odak içeride kalır
  useEffect(() => {
    const d = dialog.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
    if (open) {
      setAnswers({});
      setNonce((n) => n + 1);
    }
  }, [open]);

  /** Anketi çerçeveye gönder (hedef adres yalnız doldurma uygulaması) */
  const send = (n: number) => {
    const msg: PreviewMessage = { type: 'anket-preview:show', survey: toFillSurvey(content), nonce: n };
    frame.current?.contentWindow?.postMessage(msg, FILL_ORIGIN);
  };
  const sendRef = useRef(send);
  sendRef.current = send;

  // Çerçeveden gelen mesajlar: "hazırım" → anketi yolla; "cevaplar" → görünür/gizli listesi
  useEffect(() => {
    if (!open) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== FILL_ORIGIN || e.source !== frame.current?.contentWindow || !isPreviewMessage(e.data)) return;
      if (e.data.type === 'anket-preview:ready') sendRef.current(nonce);
      if (e.data.type === 'anket-preview:answers') setAnswers(e.data.answers);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [open, nonce]);

  /** Baştan başlat: yeni nonce ile tekrar gönder (akış sıfırlanır) */
  function restart() {
    const n = nonce + 1;
    setNonce(n);
    setAnswers({});
    send(n);
  }

  // Cihaz değişince çerçeve yeniden yüklenir; görünürlük listesi de sıfırlanır
  useEffect(() => setAnswers({}), [device]);

  // Cihaz çerçevesini ekrana sığdır (küçültme; büyütme yok)
  const size = SIZE[device];
  useLayoutEffect(() => {
    const el = stage.current;
    if (!open || !el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 32) / size.w, (el.clientHeight - 32) / size.h));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, size.w, size.h, showList]);

  const questions = allQuestions(content.sections);
  const values = logicAnswers(questions, answers);

  return (
    <dialog
      ref={dialog}
      className="preview"
      aria-label={t('preview.title')}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {open && (
        <>
          <header className="preview__bar">
            <div className="seg" role="group" aria-label={t('preview.device')}>
              <button type="button" className={'seg__btn' + (device === 'mobile' ? ' is-active' : '')} aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}>
                <Smartphone size={14} /> {t('preview.mobile')}
              </button>
              <button type="button" className={'seg__btn' + (device === 'desktop' ? ' is-active' : '')} aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>
                <Monitor size={14} /> {t('preview.desktop')}
              </button>
            </div>
            <span className="preview__note"><Eye size={14} aria-hidden="true" />{t('preview.note')}</span>
            <span className="spacer" />
            <Button variant="ghost" size="sm" icon={ListTree} aria-pressed={showList} onClick={() => setShowList((v) => !v)}>
              {t('preview.visibility')}
            </Button>
            <Button variant="secondary" size="sm" icon={RotateCcw} onClick={restart}>{t('preview.restart')}</Button>
            <Button variant="secondary" size="sm" icon={X} onClick={onClose}>{t('common:actions.close')}</Button>
          </header>

          <div className="preview__body">
            <div className="preview__stage" ref={stage}>
              {/* Ölçeklenen cihaz çerçevesi: çerçevenin kendi genişliği gerçek (390 / 1280px), böylece telefon düzeni devreye girer */}
              <div className={`device device--${device}`} style={{ width: size.w * scale, height: size.h * scale }}>
                <iframe
                  key={device} // cihaz değişince yeniden yüklenir, "hazırım" mesajıyla anket tekrar gelir
                  ref={frame}
                  title={t('preview.frameTitle')}
                  src={`${FILL_URL}/onizleme`}
                  referrerPolicy="no-referrer"
                  style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}
                />
              </div>
            </div>

            {showList && (
              <aside className="preview__side" aria-label={t('preview.visibility')}>
                <h2 className="preview__side-title">{t('preview.visibility')}</h2>
                <p className="muted small">{t('preview.visibilityHint')}</p>
                <ul className="vis-list">
                  {questions.map((q, i) => {
                    const shown = isVisible(q, values);
                    return (
                      <li key={q.id} className={shown ? '' : 'is-hidden'}>
                        {shown ? <Eye size={14} aria-label={t('preview.shown')} /> : <EyeOff size={14} aria-label={t('preview.hidden')} />}
                        <span>{i + 1}. {q.text || t('editor.questionPlaceholder')}</span>
                      </li>
                    );
                  })}
                </ul>
              </aside>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
