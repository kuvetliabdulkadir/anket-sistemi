// Kişi rolleri sekmesi (çoklu rol planı / adım 9). Bir kişi birden çok rol taşıyabilir:
// mağazadan alışveriş yapan çalışan hem çalışan hem müşteridir.
//
// Çalışan / Müşteri / Paydaş sistem rolüdür: adı değişir, pasife ALINAMAZ. Kurum kendi
// rolünü ekleyebilir (taşeron, tedarikçi…). Rol SİLİNMEZ, pasife alınır — kodu davet ve
// cevap kayıtlarında saklandığı için silmek geçmiş raporu dilsizleştirirdi.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Power, UsersRound } from 'lucide-react';
import { ApiError, foldName, personRolesApi, type PersonRole } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, Field, Modal, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { PERSON_ROLES_KEY } from '../../hooks/usePersonRoles';
import { Menu, type MenuItem } from '../../surveys/editor/Menu';
import { useToast } from '../../toast';
import { SettingsCard } from '../SettingsCard';

const KEY = ['settings', 'personRoles'] as const;

/** Addan kod önerisi: Türkçe harfler sadeleşir, boşluk alt çizgi olur. */
function kodOner(ad: string): string {
  return foldName(ad)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^([0-9])/, 'r$1')
    .slice(0, 31);
}

export function RolesTab() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: KEY, queryFn: personRolesApi.list });

  const [yeni, setYeni] = useState<{ name: string; code: string; dokunuldu: boolean } | null>(null);
  const [edit, setEdit] = useState<PersonRole | null>(null);
  const [ad, setAd] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const done = (msg: string) => {
    // Rol adı kişi kartında, grup kuralında ve yönetici kapsamında da görünüyor.
    [KEY, PERSON_ROLES_KEY, ['people'], ['groups'], ['managers']].forEach((queryKey) =>
      qc.invalidateQueries({ queryKey }),
    );
    toast(msg);
  };
  const hata = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === 'ROLE_CODE_TAKEN') return setErr(t('set.roles.codeTaken'));
      if (e.code === 'ROLE_SYSTEM') return setErr(t('set.roles.systemHint'));
      if (e.fields?.name) return setErr(t('set.roles.nameRequired'));
    }
    setErr(t('set.err.save'));
  };

  const ekle = useMutation({
    mutationFn: () =>
      personRolesApi.create({
        code: yeni!.code,
        name: yeni!.name.trim(),
        // Sıra: listenin sonuna. Sıralamayı ayrı bir ekrana bağlamak yerine 10'ar artıyor.
        sort: ((q.data ?? []).reduce((m, r) => Math.max(m, r.sort), 0) || 0) + 10,
      }),
    onSuccess: (r) => {
      setYeni(null);
      setErr(null);
      done(t('set.roles.added', { name: r.name }));
    },
    onError: hata,
  });

  const kaydet = useMutation({
    mutationFn: () => personRolesApi.update(edit!.id, { name: ad.trim(), sort: edit!.sort }),
    onSuccess: (r) => {
      setEdit(null);
      setErr(null);
      done(t('set.roles.saved', { name: r.name }));
    },
    onError: hata,
  });

  const durum = useMutation({
    mutationFn: (r: PersonRole) =>
      r.status === 'active' ? personRolesApi.deactivate(r.id) : personRolesApi.reactivate(r.id),
    onSuccess: (_d, r) =>
      done(t(r.status === 'active' ? 'set.roles.deactivated' : 'set.roles.activated', { name: r.name })),
    onError: (e) => toast(e instanceof ApiError && e.code === 'ROLE_SYSTEM' ? t('set.roles.systemHint') : t('set.err.save')),
  });

  const list = [...(q.data ?? [])].sort(
    (a, b) => Number(b.status === 'active') - Number(a.status === 'active') || a.sort - b.sort,
  );

  const menu = (r: PersonRole): MenuItem[] => [
    {
      label: t('set.roles.edit'),
      icon: Pencil,
      onSelect: () => {
        setErr(null);
        setAd(r.name);
        setEdit(r);
      },
    },
    {
      label: t(r.status === 'active' ? 'set.deactivate' : 'set.activate'),
      icon: Power,
      danger: r.status === 'active',
      disabled: r.isSystem && r.status === 'active',
      hint: r.isSystem && r.status === 'active' ? t('set.roles.systemHint') : undefined,
      onSelect: () => durum.mutate(r),
    },
  ];

  return (
    <SettingsCard title={t('set.roles.title')} desc={t('set.roles.desc')}>
      <div className="setadd">
        <Button
          variant="secondary"
          onClick={() => {
            setErr(null);
            setYeni({ name: '', code: '', dokunuldu: false });
          }}
        >
          {t('set.roles.new')}
        </Button>
      </div>

      {q.isLoading ? (
        <Skeleton height={200} />
      ) : !list.length ? (
        <EmptyState icon={UsersRound} title={t('set.roles.empty')} />
      ) : (
        <ul className="setlist">
          {list.map((r) => (
            <li key={r.id} className={'setlist__row' + (r.status === 'active' ? '' : ' is-dim')}>
              <div className="setlist__main">
                <strong>{r.name}</strong>
                <span className="setlist__meta">
                  <span>{t('set.roles.people', { count: r.personCount })}</span>
                  <code>{r.code}</code>
                </span>
              </div>
              {r.isSystem && <Badge>{t('set.roles.system')}</Badge>}
              {r.status !== 'active' && <Badge>{t('set.inactive')}</Badge>}
              <Menu label={t('set.roles.menu', { name: r.name })} items={menu(r)} backLabel={t('mgr.back')} />
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={!!yeni}
        title={t('set.roles.newTitle')}
        onClose={() => setYeni(null)}
        closeLabel={t('set.cancel')}
        width={440}
        footer={
          <>
            <Button variant="secondary" onClick={() => setYeni(null)}>
              {t('set.cancel')}
            </Button>
            <Button
              loading={ekle.isPending}
              disabled={!yeni?.name.trim() || !yeni?.code}
              onClick={() => ekle.mutate()}
            >
              {t('set.roles.add')}
            </Button>
          </>
        }
      >
        <div className="pform">
          <Field label={t('set.roles.name')} htmlFor="rl-name">
            <input
              id="rl-name"
              className="ui-input"
              value={yeni?.name ?? ''}
              maxLength={60}
              onChange={(e) => {
                const name = e.target.value;
                setErr(null);
                // Kod elle değiştirilmediyse addan türemeye devam eder.
                setYeni((y) =>
                  y ? { ...y, name, code: y.dokunuldu ? y.code : kodOner(name) } : y,
                );
              }}
            />
          </Field>
          <Field label={t('set.roles.code')} htmlFor="rl-code" error={err ?? undefined}>
            <input
              id="rl-code"
              className="ui-input"
              value={yeni?.code ?? ''}
              maxLength={31}
              onChange={(e) => {
                setErr(null);
                setYeni((y) => (y ? { ...y, code: kodOner(e.target.value), dokunuldu: true } : y));
              }}
            />
          </Field>
          <Note>{t('set.roles.codeNote')}</Note>
        </div>
      </Modal>

      <Modal
        open={!!edit}
        title={t('set.roles.editTitle')}
        onClose={() => setEdit(null)}
        closeLabel={t('set.cancel')}
        width={440}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('set.cancel')}
            </Button>
            <Button loading={kaydet.isPending} disabled={!ad.trim()} onClick={() => kaydet.mutate()}>
              {t('set.save')}
            </Button>
          </>
        }
      >
        <div className="pform">
          <Field label={t('set.roles.name')} htmlFor="rl-edit-name" error={err ?? undefined}>
            <input
              id="rl-edit-name"
              className="ui-input"
              value={ad}
              maxLength={60}
              onChange={(e) => {
                setAd(e.target.value);
                setErr(null);
              }}
            />
          </Field>
          {/* Kod değiştirilemez: davet ve cevap kayıtlarında saklanıyor. */}
          <Field label={t('set.roles.code')} htmlFor="rl-edit-code">
            <input id="rl-edit-code" className="ui-input" value={edit?.code ?? ''} readOnly disabled />
          </Field>
          <Note>{t('set.roles.codeLocked')}</Note>
        </div>
      </Modal>
    </SettingsCard>
  );
}
