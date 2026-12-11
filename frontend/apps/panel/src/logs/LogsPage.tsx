// İşlem Logları (tasarım 7.10, "/loglar"; yalnız admin) ve Etkinliğim ("/etkinligim"; herkes, yalnız kendi işlemleri).
// Aynı ekran: mine=true iken kullanıcı süzgeci ve IP/cihaz sütunu yoktur (sunucu da göndermez).
// Durumlar: yükleniyor · boş · hata · çok büyük sonuç (ilk 10.000) · saklama süresi dolmuş aralık.
//
// Dosya haritası (logs/):
//   logFilters.ts     adresteki süzgeç ↔ API sorgusu (varsayılan son 7 gün)
//   LogFilterBar.tsx  süzgeç çubuğu + "Hassas işlemler" hızlı süzgeci
//   LogTable.tsx      tablo (masaüstü) + kart (telefon), sonuç rozeti
//   LogDrawer.tsx     ayrıntı çekmecesi: meta veri + önce/sonra farkı
//   exportLogs.ts     Excel'e aktarma (işlemin kendisi de loglanır)
//   logs.css          bu ekranın stilleri
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, ScrollText, SearchX } from 'lucide-react';
import { auditApi } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { PageNote } from '../components/PageNote';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useToast } from '../toast';
import { exportLogs } from './exportLogs';
import { LogDrawer } from './LogDrawer';
import { LogFilterBar } from './LogFilterBar';
import { readFilters } from './logFilters';
import { LogCards, LogTable } from './LogTable';
import '../surveys/list/list.css';
import '../people/people.css';
import './logs.css';

export function LogsPage({ mine = false }: { mine?: boolean }) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const wide = useMediaQuery('(min-width: 900px)');
  const [sp, setSp] = useSearchParams();
  const [open, setOpen] = useState<string | null>(null);
  const f = readFilters(sp, mine);

  const list = useQuery({
    queryKey: ['audit', 'list', f.query],
    queryFn: () => auditApi.list(f.query),
    enabled: !f.rangeInvalid,
    placeholderData: keepPreviousData,
  });
  const data = list.data;
  const showIp = !mine && !!data?.showIp;

  /** Süzgeç değişince sayfa 1'e döner */
  const set = (patch: Record<string, string | undefined>) => setSp((prev) => {
    const n = new URLSearchParams(prev);
    Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    if (!('sayfa' in patch)) n.delete('sayfa');
    return n;
  }, { replace: true });
  const clear = () => setSp({}, { replace: true });

  const exp = useMutation({
    mutationFn: () => auditApi.export({ ...f.query, page: undefined }),
    onSuccess: ({ items }) => {
      exportLogs(items, showIp, mine, (k, o) => t(k, o ?? {}));
      toast(t('log.exportDone', { count: items.length }));
      qc.invalidateQueries({ queryKey: ['audit'] }); // aktarma kaydı listede görünsün
    },
    onError: () => toast(t('log.exportError')),
  });

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const page = f.query.page ?? 1;
  const keptSince = data?.keptSince;

  return (
    <div className="logpage">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t(mine ? 'log.mineTitle' : 'log.title')}</h1>
          <p className="muted small logpage__intro">{t(mine ? 'log.mineIntro' : 'log.intro')}</p>
        </div>
        <div className="page-head__acts">
          <Button variant="secondary" icon={FileDown} loading={exp.isPending} disabled={!data?.total} onClick={() => exp.mutate()}>{t('log.export')}</Button>
        </div>
      </div>

      {/* Yükleme hatasında süzgeç çubuğu gizlenir. Kayıt yokken KALIR: varsayılan aralık son 7 gün, kullanıcı aralığı genişletebilmeli. */}
      {!list.isError && <LogFilterBar f={f} mine={mine} users={data?.users ?? []} set={set} clear={clear} />}

      {f.rangeInvalid && <PageNote tone="error" title={t('log.rangeError')} />}
      {keptSince && f.from < keptSince && <PageNote title={t('log.expiredTitle')}>{t('log.expiredText', { date: formatDate(keptSince) })}</PageNote>}
      {data?.truncated && <PageNote tone="warn" title={t('log.truncatedTitle', { limit: data.limit.toLocaleString('tr-TR') })}>{t('log.truncatedText')}</PageNote>}

      {f.rangeInvalid ? null : list.isLoading ? (
        <div className="list-skeleton" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={48} />)}</div>
      ) : list.isError || !data ? (
        <ErrorState title={t('log.loadError')} action={<Button variant="secondary" onClick={() => list.refetch()}>{t('log.retry')}</Button>} />
      ) : data.items.length === 0 ? (
        <EmptyState icon={f.narrowed ? SearchX : ScrollText} title={t(mine ? 'log.mineEmpty' : 'log.empty')} text={f.narrowed ? t('log.emptyHint') : undefined}
          action={f.narrowed ? <Button variant="secondary" onClick={clear}>{t('log.filter.clear')}</Button> : undefined} />
      ) : (
        <>
          <p className="muted small plist__count">{t('log.count', { count: data.total })}</p>
          {wide ? <LogTable items={data.items} showIp={showIp} showUser={!mine} onOpen={setOpen} /> : <LogCards items={data.items} showUser={!mine} onOpen={setOpen} />}
          {pages > 1 && (
            <nav className="plist__pager" aria-label={t('log.pager')}>
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => set({ sayfa: String(page - 1) })}>{t('log.prev')}</Button>
              <span className="table__num">{t('log.page', { page, pages })}</span>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => set({ sayfa: String(page + 1) })}>{t('log.next')}</Button>
            </nav>
          )}
        </>
      )}
      <LogDrawer id={open} showIp={showIp} onClose={() => setOpen(null)} />
    </div>
  );
}
