// Ulaşılamayacak kişiler: ad + neden (telefon yok / SMS izni yok / portal hesabı yok). Excel'e (CSV) indirilebilir.
import type { AudiencePreview } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { downloadXlsx } from '../../lib/xlsx';

interface Props {
  open: boolean;
  list: AudiencePreview['unreachableList'];
  onClose: () => void;
}

export function UnreachableModal({ open, list, onClose }: Props) {
  const { t } = useTranslation('panel');
  const reason = (r: string) => t(`wizard.reason.${r}`);
  return (
    <Modal
      open={open}
      title={t('wizard.unreach.title', { count: list.length })}
      onClose={onClose}
      closeLabel={t('actions.close', { ns: 'common' })}
      footer={
        <Button variant="secondary" onClick={() => downloadXlsx(t('wizard.unreach.file'), [[t('wizard.aud.colName'), t('wizard.unreach.reason')], ...list.map((x) => [x.name, reason(x.reason)])])}>
          {t('wizard.unreach.download')}
        </Button>
      }
    >
      <ul className="wz-unreach">
        {list.map((x) => (
          <li key={x.id}>
            <span>{x.name}</span>
            <span className="muted small">{reason(x.reason)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
