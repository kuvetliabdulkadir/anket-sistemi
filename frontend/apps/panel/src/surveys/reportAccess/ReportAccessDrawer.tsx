// Rapor erişimi çekmecesi: mod (Standart/Özel) ve özelde kişi seçimi (arama + çoklu seçim + seçilenler).
// Adaylar sunucudan: rapor görme izni olan etkin kullanıcılar. Kayıt tek istekte (mod + liste).
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { ApiError, surveysApi, type ReportAccess, type ReportAccessMode, type ReportViewer } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer } from '@anket/ui';
import { SelectedList } from '../../components/SelectedList';
import { useDebounced } from '../../hooks/useDebounced';
import { useToast } from '../../toast';
import { qk, useReportAccessCandidates } from '../queries';
import { ReportAccessModeField } from './ReportAccessModeField';

const ARAMA_SINIRI = 50;

interface Props {
  surveyId: string;
  open: boolean;
  current: ReportAccess;
  onClose: () => void;
}

export function ReportAccessDrawer({ surveyId, open, current, onClose }: Props) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<ReportAccessMode>(current.mode);
  const [secili, setSecili] = useState<ReportViewer[]>(current.viewers);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 300);

  // Her açılışta kayıtlı hâlden başlar
  useEffect(() => {
    if (!open) return;
    setMode(current.mode);
    setSecili(current.viewers);
    setText('');
  }, [open, current]);

  const ozel = mode === 'restricted';
  const { data, isFetching } = useReportAccessCandidates(surveyId, q, open && ozel);
  const adaylar = data?.items ?? [];
  const seciliMi = (id: string) => secili.some((x) => x.id === id);
  const degistir = (v: ReportViewer) =>
    setSecili((l) => (l.some((x) => x.id === v.id) ? l.filter((x) => x.id !== v.id) : [...l, v]));

  const kaydet = useMutation({
    mutationFn: () => surveysApi.saveReportAccess(surveyId, { mode, viewerIds: secili.map((x) => x.id) }),
    onSuccess: (r) => {
      qc.setQueryData(qk.reportAccess(surveyId), r);
      toast(t('reportAccess.saved'));
      onClose();
    },
  });
  const hata =
    kaydet.error instanceof ApiError && kaydet.error.status === 422
      ? t('reportAccess.invalidViewers')
      : kaydet.isError
        ? t('reportAccess.saveError')
        : null;

  return (
    <Drawer
      open={open}
      title={t('reportAccess.drawerTitle')}
      onClose={onClose}
      closeLabel={t('actions.close', { ns: 'common' })}
      width={560}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('reportAccess.cancel')}</Button>
          <Button loading={kaydet.isPending} onClick={() => kaydet.mutate()}>{t('reportAccess.save')}</Button>
        </>
      }
    >
      <ReportAccessModeField name="ra-drawer-mode" value={mode} onChange={setMode} />

      {ozel && (
        <div className="ra-people">
          <SelectedList
            title={t('reportAccess.selected', { count: secili.length })}
            items={secili.map((x) => ({ id: x.id, name: x.name, sub: x.email }))}
            emptyText={t('reportAccess.noneSelected')}
            removeLabel={(name) => t('reportAccess.remove', { name })}
            onRemove={(id) => setSecili((l) => l.filter((x) => x.id !== id))}
          />
          <label className="fbar__search tsearch">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">{t('reportAccess.search')}</span>
            <input
              className="ui-input"
              type="search"
              value={text}
              maxLength={100}
              placeholder={t('reportAccess.searchPlaceholder')}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <p className="muted small">{t('reportAccess.searchHint')}</p>
          <ul className="ra-cands" aria-busy={isFetching}>
            {adaylar.map((v) => (
              <li key={v.id}>
                <label className={'ra-cands__row' + (seciliMi(v.id) ? ' is-selected' : '')}>
                  <input type="checkbox" checked={seciliMi(v.id)} onChange={() => degistir(v)} />
                  <span>
                    {v.name}
                    {v.email && <span className="muted small"> · {v.email}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {!isFetching && adaylar.length === 0 && <p className="muted small">{t('reportAccess.noMatch')}</p>}
          {adaylar.length >= ARAMA_SINIRI && <p className="muted small">{t('reportAccess.moreResults')}</p>}
          <p className="muted small">{t('reportAccess.scopeNote')}</p>
        </div>
      )}
      {hata && <p className="form-error" role="alert">{hata}</p>}
    </Drawer>
  );
}
