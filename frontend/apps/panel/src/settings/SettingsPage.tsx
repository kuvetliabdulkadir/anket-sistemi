// Ayarlar (tasarım 7.9, "/ayarlar/:sekme"): solda dikey sekmeler (masaüstü), telefonda üstte açılır seçici; sağda form kartları.
// Admin tüm sekmeleri görür; "Mesaj şablonlarını yönet" yetkisi olan yönetici yalnız Mesaj şablonlarını.
// Kaydedilmemiş değişiklikle sekme değiştirilirse kendi onay penceremiz açılır (tarayıcı uyarısı kullanılmaz).
//
// Dosya haritası (settings/):
//   useSettingForm.ts   kartların ortak form durumu + değişiklik bildirimi (DirtyContext)
//   SettingsCard.tsx    başlık + alanlar + kendi Kaydet düğmesi
//   tabs.ts             sekme listesi (adres, ikon, kim görür)
//   settings.css        bu ekranın stilleri
//   general/ sms/ templates/ fill/ sources/ retention/ tags/ categories/   sekmeler
import { Select } from '../components/Select';
import { useCallback, useRef, useState } from 'react';
import { Navigate, NavLink, useNavigate, useParams } from 'react-router';
import { useTranslation } from '@anket/i18n';
import { useMe } from '../auth';
import { ConfirmDialog } from '../surveys/list/ActionDialogs';
import { settingTabs } from './tabs';
import { DirtyContext } from './useSettingForm';
import '../surveys/detail/detail.css';
import '../people/people.css';
import './settings.css';

export function SettingsPage() {
  const { t } = useTranslation('admin');
  const { sekme } = useParams();
  const navigate = useNavigate();
  const me = useMe().data;
  const tabs = settingTabs.filter((x) => me && x.visible(me));
  const current = tabs.find((x) => x.slug === sekme);
  // Kaydedilmemiş değişikliği olan kartlar (anahtar → değişti mi)
  const dirty = useRef(new Map<string, boolean>());
  const report = useCallback((key: string, d: boolean) => { if (d) dirty.current.set(key, true); else dirty.current.delete(key); }, []);
  const [pending, setPending] = useState<string | null>(null);

  if (!tabs.length) return null;
  if (!current) return <Navigate to={`/ayarlar/${tabs[0].slug}`} replace />;

  const go = (slug: string) => {
    if (slug === current.slug) return;
    if (dirty.current.size) setPending(slug);
    else navigate(`/ayarlar/${slug}`);
  };
  const Tab = current.component;

  return (
    <div className="setpage">
      <div className="setlayout">
        <div className="setside">
          <div className="page-head"><h1 className="page-title">{t('set.title')}</h1></div>
          <nav className="setnav" aria-label={t('set.navLabel')}>
            {tabs.map((x) => (
              <NavLink key={x.slug} to={`/ayarlar/${x.slug}`} className={({ isActive }) => 'setnav__item' + (isActive ? ' is-active' : '')}
                onClick={(e) => { e.preventDefault(); go(x.slug); }}>
                <x.icon size={16} aria-hidden="true" />
                <span>{t(`set.tab.${x.slug}`)}</span>
                {x.soon && <span className="setnav__soon">{t('set.soon')}</span>}
              </NavLink>
            ))}
          </nav>
          <label className="setnav-mobile">
            <span className="sr-only">{t('set.navLabel')}</span>
            <Select className="ui-input" value={current.slug} onChange={(e) => go(e.target.value)}>
              {tabs.map((x) => <option key={x.slug} value={x.slug}>{t(`set.tab.${x.slug}`)}</option>)}
            </Select>
          </label>
        </div>
        <div className="setmain">
          <DirtyContext.Provider value={report}>
            <Tab key={current.slug} />
          </DirtyContext.Provider>
        </div>
      </div>
      <ConfirmDialog open={!!pending} title={t('set.leave.title')} text={t('set.leave.text')} okLabel={t('set.leave.ok')} danger busy={false}
        onClose={() => setPending(null)}
        onOk={() => { const s = pending!; setPending(null); dirty.current.clear(); navigate(`/ayarlar/${s}`); }} />
    </div>
  );
}
