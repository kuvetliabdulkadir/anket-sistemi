// "Bu kişi zaten var mı?" penceresi (tasarım 7.6.4-3): girilen kayıt ile benzer kayıt yan yana
// (ad, birim, telefonun son 4 hanesi, kaynak). Seçenekler: Mevcut kaydı güncelle · Farklı kişi, yeni ekle (gerekçe zorunlu, loglanır) · Vazgeç.
import { useState } from 'react';
import type { PersonRef } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, Modal } from '@anket/ui';

interface Props {
  entered: { name: string; unit: string; phoneLast4: string | null };
  similar: PersonRef[];
  busy: boolean;
  onMerge: (id: string) => void;
  onNew: (reason: string) => void;
  onClose: () => void;
}

function Card({ title, name, unit, phone, source }: { title: string; name: string; unit: string; phone: string | null; source?: string }) {
  const { t } = useTranslation('panel');
  return (
    <div className="dupcard">
      <span className="muted small">{title}</span>
      <strong>{name}</strong>
      <span>{unit}</span>
      <span className="table__num">{phone ? `•••• ${phone}` : t('people.noPhone')}</span>
      {source && <span className="muted small">{source}</span>}
    </div>
  );
}

export function DuplicateDialog({ entered, similar, busy, onMerge, onNew, onClose }: Props) {
  const { t } = useTranslation('panel');
  const d = (k: string) => t(`people.dup.${k}`);
  const [pick, setPick] = useState(similar[0]?.id ?? '');
  const [asNew, setAsNew] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <Modal open title={d('title')} onClose={onClose} closeLabel={t('actions.close', { ns: 'common' })} width={620}
      footer={asNew ? (
        <>
          <Button variant="ghost" onClick={() => setAsNew(false)}>{t('surveys.actions.back')}</Button>
          <Button loading={busy} disabled={!reason.trim()} onClick={() => onNew(reason.trim())}>{d('addNew')}</Button>
        </>
      ) : (
        <>
          <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
          <Button variant="secondary" onClick={() => setAsNew(true)}>{d('different')}</Button>
          <Button loading={busy} onClick={() => onMerge(pick)}>{d('merge')}</Button>
        </>
      )}>
      <p className="muted">{d('text')}</p>
      <div className="dupgrid">
        <Card title={d('entered')} name={entered.name} unit={entered.unit} phone={entered.phoneLast4} />
        <div role="radiogroup" aria-label={d('existing')} className="dupgrid__list">
          {similar.map((s) => (
            <label key={s.id} className={'dupchoice' + (pick === s.id ? ' is-checked' : '')}>
              <input type="radio" name="dup" checked={pick === s.id} onChange={() => setPick(s.id)} />
              <Card title={d('existing')} name={s.name} unit={s.unit} phone={s.phoneLast4} source={t(`people.source.${s.source}`)} />
            </label>
          ))}
        </div>
      </div>
      {asNew && (
        <Field label={d('reason')} htmlFor="dup-reason" hint={d('reasonHint')}>
          <input id="dup-reason" className="ui-input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      )}
    </Modal>
  );
}
