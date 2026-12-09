// Yorumlar sekmesi: açık uçlu soru seçici, arama, sıralama, kart listesi (sayfalı).
// Metinler maskeli gelir ([İSİM], [TELEFON]); maskeler vurgulanır. Anonimde tarih sırası yoktur, yalnız karışık sıra.
// "Ham hali göster" yalnız "Ham yorum görme" yetkisiyle ve her açılış işlem loguna yazılır.
// Açılan ham metin "Yeniden maskele" ile kapatılır; aynı yorumu yeniden açmak sunucuya gitmez (yeni log düşmez).
// Ham açma gerekçe + kod ister (K6): gerekçe rapor başına 5 dk bellekte, her açılış ayrı kayıt.
// "Hepsini göster": sayfadaki tüm yorumların ham hâli tek istekte (raw=1) gelir; tek gerekçe, tek log kaydı.
// Maske vurgusu gerçek etiketleri de tanır: "[isim gizlendi]", "[telefon gizlendi]" … (K16).
import { Select } from '../../../components/Select';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Search } from 'lucide-react';
import { reportsApi, type CommentItem, type CommentSort, type ReportSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useDebounced } from '../../../hooks/useDebounced';
import { useComments } from '../../queries';
import {
  hassasHataAnahtari,
  kapiHatasi,
  useSensitiveAccess,
  type SensitiveAccess,
} from '../../sensitive/useSensitiveAccess';

/** Maske etiketi: sunucunun "[isim gizlendi]" biçimi ya da eski sahte "[İSİM]" biçimi. */
const MASKE = /(\[(?:[a-zçğıöşü-]+ gizlendi|[A-ZÇĞİÖŞÜ-]+)\])/u;

/** Maske parçalarını vurgular: "[isim gizlendi] bey" → <mark>[isim gizlendi]</mark> bey */
function Masked({ text }: { text: string }) {
  return <>{text.split(MASKE).map((part, i) => (i % 2 === 1 ? <mark key={i} className="cmask">{part}</mark> : part))}</>;
}

function Comment({ c, surveyId, canRaw, access, rawAll }: { c: CommentItem; surveyId: string; canRaw: boolean; access: SensitiveAccess; rawAll?: string }) {
  const { t } = useTranslation('panel');
  const raw = useMutation({
    mutationFn: (j: string) => reportsApi.commentRaw(surveyId, c.id, j),
    // Kod ya da gerekçe isteniyorsa pencere açılır, sonra aynı yorum yeniden denenir
    onError: (err) => access.handleError(err, (j) => raw.mutate(j)),
  });
  const [open, setOpen] = useState(true); // ham metin geldikten sonra görünür mü
  return (
    <li className="ccard">
      {c.field && <span className="muted small">{c.field}</span>}
      <p className="ccard__text"><Masked text={c.text} /></p>
      {c.masked && canRaw && rawAll !== undefined ? (
        <p className="ccard__raw"><span className="muted small">{t('reports.cm.rawLabel')}</span>{rawAll}</p>
      ) : c.masked && canRaw && (
        raw.data && open ? (
          <>
            <p className="ccard__raw"><span className="muted small">{t('reports.cm.rawLabel')}</span>{raw.data.text}</p>
            <Button variant="ghost" size="sm" icon={EyeOff} onClick={() => setOpen(false)}>{t('reports.cm.remask')}</Button>
          </>
        ) : (
          <Button variant="ghost" size="sm" icon={Eye} loading={raw.isPending} onClick={() => (raw.data ? setOpen(true) : access.run((j) => raw.mutate(j)))} title={t('reports.cm.rawHint')}>{t('reports.cm.raw')}</Button>
        )
      )}
      {raw.isError && !kapiHatasi(raw.error) && <p className="ed-note is-error">{t(hassasHataAnahtari(raw.error, 'reports.cm.rawError'))}</p>}
    </li>
  );
}

export function CommentsTab({ r }: { r: ReportSummary }) {
  const { t } = useTranslation('panel');
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<CommentSort>('random');
  const [page, setPage] = useState(1);
  const term = useDebounced(q, 300);
  const questionId = sp.get('soru') ?? undefined;
  const access = useSensitiveAccess(r.surveyId);
  const { data, isLoading, isError, refetch } = useComments(r.surveyId, { questionId, q: term || undefined, sort, page }, r.waveId);
  // Toplu ham görünüm yalnız açıldığı sorgu için geçerli: soru/arama/sıra/sayfa değişince kendiliğinden kapanır
  const anahtar = [data?.questionId, term, sort, page].join('|');
  const [hepsi, setHepsi] = useState<{ anahtar: string; metin: Map<string, string> } | null>(null);
  const rawAll = useMutation({
    mutationFn: (j: string) =>
      reportsApi.comments(r.surveyId, { questionId: data?.questionId ?? undefined, q: term || undefined, sort, page, raw: 1 }, r.waveId, j),
    onSuccess: (res) => setHepsi({ anahtar, metin: new Map(res.items.map((x) => [x.id, x.text])) }),
    onError: (err) => access.handleError(err, (j) => rawAll.mutate(j)),
  });
  const hamAcik = hepsi?.anahtar === anahtar ? hepsi.metin : null;

  const pickQuestion = (id: string) => {
    setPage(1);
    setSp((prev) => { const n = new URLSearchParams(prev); n.set('soru', id); return n; }, { replace: true });
  };

  if (isLoading) return <Skeleton height={300} />;
  if (isError || !data) return <ErrorState title={t('reports.cm.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="cm">
      <div className="fbar">
        <Select className="ui-input fbar__select cm__q" aria-label={t('reports.cm.question')} value={data.questionId ?? ''} onChange={(e) => pickQuestion(e.target.value)}>
          {data.questions.map((x) => <option key={x.id} value={x.id}>{t('reports.cm.option', { text: x.text, count: x.count })}</option>)}
        </Select>
        <label className="fbar__search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{t('reports.cm.search')}</span>
          <input className="ui-input" type="search" value={q} placeholder={t('reports.cm.search')} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </label>
        {data.sorts.length > 1 ? (
          <Select className="ui-input fbar__select" aria-label={t('reports.cm.sort')} value={sort} onChange={(e) => { setSort(e.target.value as CommentSort); setPage(1); }}>
            {data.sorts.map((s) => <option key={s} value={s}>{t(`reports.cm.sorts.${s}`)}</option>)}
          </Select>
        ) : (
          <span className="muted small" title={t('reports.cm.anonSortHint')}>{t('reports.cm.anonSort')}</span>
        )}
      </div>

      <div className="cm__note">
        <p className="muted small">{t('reports.cm.maskNote')}</p>
        {r.canRawComments && data.items.some((c) => c.masked) && (
          hamAcik ? (
            <Button variant="ghost" size="sm" icon={EyeOff} onClick={() => setHepsi(null)}>{t('reports.cm.remaskAll')}</Button>
          ) : (
            <Button variant="ghost" size="sm" icon={Eye} loading={rawAll.isPending} title={t('reports.cm.rawHint')}
              onClick={() => access.run((j) => rawAll.mutate(j))}>{t('reports.cm.rawAll')}</Button>
          )
        )}
      </div>
      {rawAll.isError && !kapiHatasi(rawAll.error) && <p className="ed-note is-error">{t(hassasHataAnahtari(rawAll.error, 'reports.cm.rawError'))}</p>}

      {data.items.length === 0 ? (
        <EmptyState title={t('reports.cm.empty')} />
      ) : (
        <ul className={data.compact ? 'cm__chips' : 'cm__list'}>
          {data.items.map((c) => <Comment key={c.id} c={c} surveyId={r.surveyId} canRaw={r.canRawComments} access={access} rawAll={hamAcik?.get(c.id)} />)}
        </ul>
      )}

      {pages > 1 && (
        <nav className="cm__pager" aria-label={t('reports.cm.pager')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('reports.cm.prev')}</Button>
          <span className="table__num">{t('reports.cm.page', { page, pages, total: data.total })}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('reports.cm.next')}</Button>
        </nav>
      )}
      {access.dialogs}
    </div>
  );
}
