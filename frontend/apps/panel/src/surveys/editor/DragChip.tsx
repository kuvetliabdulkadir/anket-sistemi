// Sürüklenirken imlecin altında görünen küçük kutu (tip adı veya soru metni).
import type { Section } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { findQuestion } from './ops';
import type { DragData } from './Palette';
import { TYPE_META } from './typeMeta';

export function DragChip({ data, sections }: { data: DragData; sections: Section[] }) {
  const { t } = useTranslation('panel');
  if (data.kind === 'type') {
    const Icon = TYPE_META[data.type].icon;
    return <div className="drag-chip"><Icon size={16} />{t(`qtype.${data.type}`)}</div>;
  }
  const q = data.kind === 'lib' ? data.question : findQuestion(sections, data.id)?.question;
  return <div className="drag-chip drag-chip--card">{q?.text || t('editor.questionPlaceholder')}</div>;
}
