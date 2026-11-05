// Gruplanmış yetki onay kutuları (tasarım 7.8.3): Anket · Gönderim · Rapor · Rehber · Organizasyon · Ayarlar.
// Liste sunucudan gelir (permissions.catalog). Hassas izinler kilit ikonu ve sol kenarda uyarı çizgisiyle gösterilir.
// Yönetici detayı ve yetki paketi penceresi ortak kullanır; satırın durumu (işaret, kapalı, not) dışarıdan verilir.
import { Lock } from 'lucide-react';
import type { Permission, PermissionCatalog } from '@anket/api';
import { useTranslation } from '@anket/i18n';

export interface PermRow {
  checked: boolean;
  disabled?: boolean;
  note?: string; // sağda küçük açıklama: "Pakette", "Ek", "Üst yöneticide yok", "31 Aralık'a kadar"
  warn?: boolean; // not uyarı renginde
}

interface Props {
  catalog: PermissionCatalog;
  row: (code: Permission) => PermRow;
  onToggle: (code: Permission, sensitive: boolean, next: boolean) => void;
  readOnly?: boolean;
}

export function PermissionChecklist({ catalog, row, onToggle, readOnly }: Props) {
  const { t } = useTranslation('admin');
  return (
    <div className="perms">
      {catalog.groups.map((g) => (
        <fieldset key={g.id} className="perms__group">
          <legend>{t(`permGroup.${g.id}`)}</legend>
          {g.perms.map(({ code, sensitive }) => {
            const r = row(code);
            return (
              <label key={code} className={'perms__row' + (sensitive ? ' is-sensitive' : '') + (r.disabled ? ' is-disabled' : '')}>
                <input type="checkbox" checked={r.checked} disabled={readOnly || r.disabled} onChange={(e) => onToggle(code, sensitive, e.target.checked)} />
                <span className="perms__label">
                  {t(`perm.${code}`)}
                  {sensitive && <Lock size={13} aria-label={t('mgr.perm.sensitive')} />}
                </span>
                {r.note && <span className={'perms__note' + (r.warn ? ' is-warn' : '')}>{r.note}</span>}
              </label>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
