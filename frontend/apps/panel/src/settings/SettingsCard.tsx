// Ayar kartı (tasarım 7.9 "Layout"): başlık + kısa açıklama + alanlar + kendi Kaydet düğmesi (değişiklik yoksa kapalı).
// Kaydetme hatası kartın içinde gösterilir. Kaydetme düğmesi olmayan bilgi kartları için "footer" verilmez.
import type { ReactNode } from 'react';
import { useTranslation } from '@anket/i18n';
import { Button, Skeleton } from '@anket/ui';
import { Note } from '../components/formBits';

interface Props {
  title: string;
  desc?: string;
  children: ReactNode;
  /** Kaydet düğmeli kart */
  form?: { dirty: boolean; saving: boolean; failed: boolean; save: () => void; reset: () => void; saveLabel?: string };
  loading?: boolean;
  aside?: ReactNode; // başlığın sağında (durum rozeti, ikincil düğme)
}

export function SettingsCard({ title, desc, children, form, loading, aside }: Props) {
  const { t } = useTranslation('admin');
  return (
    <section className="ui-card setcard">
      <header className="setcard__head">
        <div>
          <h2 className="setcard__title">{title}</h2>
          {desc && <p className="setcard__desc">{desc}</p>}
        </div>
        {aside}
      </header>
      <div className="setcard__body">{loading ? <Skeleton height={120} /> : children}</div>
      {form && !loading && (
        <footer className="setcard__foot">
          {form.failed && <Note tone="error">{t('set.err.save')}</Note>}
          {form.dirty && <span className="setcard__dirty"><span className="setcard__dot" aria-hidden="true" />{t('set.unsaved')}</span>}
          <span className="spacer" />
          {form.dirty && <Button variant="ghost" onClick={form.reset} disabled={form.saving}>{t('set.discard')}</Button>}
          <Button disabled={!form.dirty} loading={form.saving} onClick={form.save}>{form.saveLabel ?? t('set.save')}</Button>
        </footer>
      )}
    </section>
  );
}
