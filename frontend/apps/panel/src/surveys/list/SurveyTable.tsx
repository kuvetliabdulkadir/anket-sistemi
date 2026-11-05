// Anketlerim tablo görünümü (masaüstü): seçim kutusu, ad, durum, gizlilik, katılım, son gün, son değişiklik, ⋯.
// Satırın tamamı tıklanabilir değildir (seçim ve menüyle karışmasın): anket adı bağlantıdır.
import { Link } from 'react-router';
import type { Category, SurveySummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { PrivacyBadge } from '@anket/ui';
import { Menu, type MenuItem } from '../editor/Menu';
import { Deadline, Participation, StatusWithHint, SubLine, Updated } from './cells';

interface Props {
  items: SurveySummary[];
  cats: Category[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  itemsFor: (s: SurveySummary) => MenuItem[];
  menuLabel: (s: SurveySummary) => string;
}

export const surveyHref = (s: SurveySummary) => (s.status === 'draft' ? `/anketler/${s.id}/duzenle` : `/anketler/${s.id}`);

export function SurveyTable({ items, cats, selected, onToggle, onToggleAll, itemsFor, menuLabel }: Props) {
  const { t } = useTranslation('panel');
  const allOn = items.length > 0 && items.every((s) => selected.has(s.id));
  const someOn = !allOn && items.some((s) => selected.has(s.id));

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th className="table__check">
              <input
                type="checkbox"
                aria-label={t('surveys.selectAll')}
                checked={allOn}
                ref={(el) => { if (el) el.indeterminate = someOn; }}
                onChange={onToggleAll}
              />
            </th>
            <th>{t('surveys.colTitle')}</th>
            <th>{t('surveys.colStatus')}</th>
            <th>{t('surveys.colPrivacy')}</th>
            <th>{t('surveys.colParticipation')}</th>
            <th>{t('surveys.colDeadline')}</th>
            <th>{t('surveys.colUpdated')}</th>
            <th><span className="sr-only">{t('surveys.colActions')}</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.id} className={selected.has(s.id) ? 'is-selected' : undefined}>
              <td className="table__check">
                <input
                  type="checkbox"
                  aria-label={t('surveys.select', { title: s.title })}
                  checked={selected.has(s.id)}
                  onChange={() => onToggle(s.id)}
                />
              </td>
              <td>
                <div className="table__main">
                  <Link to={surveyHref(s)} className="table__link">{s.title}</Link>
                  <SubLine s={s} cat={cats.find((c) => c.id === s.categoryId)} />
                </div>
              </td>
              <td><StatusWithHint s={s} /></td>
              <td>
                <PrivacyBadge anonymous={s.privacy === 'anonymous'} label={t(`surveys.filter.${s.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} />
              </td>
              <td><Participation s={s} /></td>
              <td><Deadline s={s} /></td>
              <td><Updated iso={s.updatedAt} /></td>
              <td className="table__actions">
                <Menu label={menuLabel(s)} items={itemsFor(s)} backLabel={t('surveys.actions.back')} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
