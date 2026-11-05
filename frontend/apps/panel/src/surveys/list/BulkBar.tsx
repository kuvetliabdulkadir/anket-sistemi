// Toplu işlem çubuğu: satır seçilince listenin üstünde çıkar.
// "3 seçili — Arşivle · Excel'e aktar (liste) · Seçimi kaldır". Arşivleme yalnız biten anketlere uygulanır.
import { Archive, FileDown, X } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button } from '@anket/ui';

interface Props {
  count: number;
  busy: boolean;
  onArchive: () => void;
  onExport: () => void;
  onClear: () => void;
}

export function BulkBar({ count, busy, onArchive, onExport, onClear }: Props) {
  const { t } = useTranslation('panel');
  return (
    <div className="bulkbar" role="region" aria-label={t('surveys.bulk.selected', { count })}>
      <strong>{t('surveys.bulk.selected', { count })}</strong>
      <span className="spacer" />
      <Button variant="secondary" size="sm" icon={Archive} loading={busy} onClick={onArchive}>{t('surveys.bulk.archive')}</Button>
      <Button variant="secondary" size="sm" icon={FileDown} onClick={onExport}>{t('surveys.bulk.export')}</Button>
      <Button variant="ghost" size="sm" icon={X} onClick={onClear}>{t('surveys.bulk.clear')}</Button>
    </div>
  );
}
