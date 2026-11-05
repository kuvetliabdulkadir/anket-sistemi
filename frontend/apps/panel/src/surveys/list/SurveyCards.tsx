// Anketlerim kart görünümü: masaüstünde seçilebilir, telefonda her zaman bu görünüm.
// Kart: ad, rozetler, katılım çubuğu, son gün, ⋯. Kartın adı bağlantıdır.
import { Link } from 'react-router';
import type { Category, SurveySummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { PrivacyBadge } from '@anket/ui';
import { Menu, type MenuItem } from '../editor/Menu';
import { Deadline, Participation, StatusWithHint, SubLine, Updated } from './cells';
import { surveyHref } from './SurveyTable';

interface Props {
  items: SurveySummary[];
  cats: Category[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  itemsFor: (s: SurveySummary) => MenuItem[];
  menuLabel: (s: SurveySummary) => string;
}

export function SurveyCards({ items, cats, selected, onToggle, itemsFor, menuLabel }: Props) {
  const { t } = useTranslation('panel');
  return (
    <ul className="scards">
      {items.map((s) => {
        const cat = cats.find((c) => c.id === s.categoryId);
        return (
          <li key={s.id} className={'scard' + (selected.has(s.id) ? ' is-selected' : '')}>
            {cat && <span className="scard__stripe" style={{ background: cat.color }} aria-hidden="true" />}
            <div className="scard__head">
              <input
                type="checkbox"
                className="scard__check"
                aria-label={t('surveys.select', { title: s.title })}
                checked={selected.has(s.id)}
                onChange={() => onToggle(s.id)}
              />
              <div className="table__main">
                <Link to={surveyHref(s)} className="table__link">{s.title}</Link>
                <SubLine s={s} cat={cat} />
              </div>
              <Menu label={menuLabel(s)} items={itemsFor(s)} backLabel={t('surveys.actions.back')} />
            </div>
            <div className="scard__badges">
              <StatusWithHint s={s} />
              <PrivacyBadge anonymous={s.privacy === 'anonymous'} label={t(`surveys.filter.${s.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} />
            </div>
            <Participation s={s} />
            <div className="scard__foot">
              <Deadline s={s} />
              <span className="scard__updated"><Updated iso={s.updatedAt} /></span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
