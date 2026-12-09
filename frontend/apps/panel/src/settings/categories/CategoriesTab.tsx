// Anket kategorileri sekmesi (tasarım 7.9-10): ad, renk, kullanan anket/şablon sayısı, oluşturan, durum.
// Eylemler: Düzenle (ad + renk), Birleştir (ör. "Isg" → "İş güvenliği"; anket ve şablonlar taşınır, kaynak pasife alınır),
// Pasife al / Aktifleştir. Hazır şablon kategorisi pasife alınamaz ve başka kategoriye birleştirilemez.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FolderTree, Merge, Pencil, Plus, Power } from 'lucide-react';
import { ApiError, CATEGORY_COLORS, categoriesApi, categoryAdminApi, type CategoryAdmin } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, Field, Modal, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Menu, type MenuItem } from '../../surveys/editor/Menu';
import { useToast } from '../../toast';
import { SettingsCard } from '../SettingsCard';

const KEY = ['settings', 'categories'] as const;

export function CategoriesTab() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: KEY, queryFn: categoryAdminApi.list });
  const [edit, setEdit] = useState<CategoryAdmin | null>(null);
  const [merge, setMerge] = useState<CategoryAdmin | null>(null);
  const [form, setForm] = useState<{ name: string; color: string; target: string }>({ name: '', color: CATEGORY_COLORS[0], target: '' });
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState(''); // satır içi "Yeni kategori" formu
  const [newErr, setNewErr] = useState<string | null>(null);

  const refresh = (msg: string) => {
    // Kategori adı/rengi anket listesi, şablonlar ve raporlarda da görünür
    [KEY, ['categories'], ['surveys'], ['templates'], ['reports']].forEach((queryKey) => qc.invalidateQueries({ queryKey }));
    toast(msg);
  };
  const errText = (e: unknown) => t(e instanceof ApiError ? (e.fields?.name === 'taken' ? 'set.cat.taken' : `set.cat.err.${e.code}`) : 'set.err.save', { defaultValue: t('set.err.save') });
  // Yeni kategori: ilk hazır renkle açılır, rengi sonra Düzenle ile değişir
  const add = useMutation({
    mutationFn: () => categoriesApi.create({ name: newName.trim(), color: CATEGORY_COLORS[0] }),
    onSuccess: (c) => { setNewName(''); setNewErr(null); refresh(t('set.cat.added', { name: c.name })); },
    onError: (e) => setNewErr(errText(e)),
  });
  const save = useMutation({
    mutationFn: () => categoryAdminApi.update(edit!.id, { name: form.name, color: form.color }),
    onSuccess: (c) => { setEdit(null); refresh(t('set.cat.saved', { name: c.name })); },
    onError: (e) => setErr(errText(e)),
  });
  const doMerge = useMutation({
    mutationFn: () => categoryAdminApi.merge(merge!.id, form.target),
    onSuccess: (r) => { setMerge(null); refresh(t('set.cat.merged', { count: r.moved })); },
    onError: (e) => setErr(errText(e)),
  });
  const toggle = useMutation({
    mutationFn: (c: CategoryAdmin) => categoryAdminApi.setActive(c.id, !c.active),
    onSuccess: (_d, c) => refresh(t(c.active ? 'set.cat.deactivated' : 'set.cat.activated', { name: c.name })),
    onError: (e) => toast(errText(e)),
  });

  const list = [...(q.data ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'tr'));
  const targets = list.filter((c) => c.active && c.id !== merge?.id);
  const target = targets.find((c) => c.id === form.target);
  const isPreset = (CATEGORY_COLORS as readonly string[]).includes(form.color); // serbest renk mi?
  const menu = (c: CategoryAdmin): MenuItem[] => [
    { label: t('set.cat.edit'), icon: Pencil, onSelect: () => { setErr(null); setForm({ ...form, name: c.name, color: c.color }); setEdit(c); } },
    { label: t('set.cat.merge'), icon: Merge, disabled: !c.active || c.builtIn, hint: c.builtIn ? t('set.cat.builtInHint') : undefined,
      onSelect: () => { setErr(null); setForm({ ...form, target: '' }); setMerge(c); } },
    { label: t(c.active ? 'set.deactivate' : 'set.activate'), icon: Power, danger: c.active, disabled: c.active && c.builtIn,
      hint: c.active && c.builtIn ? t('set.cat.builtInHint') : undefined, onSelect: () => toggle.mutate(c) },
  ];

  return (
    <SettingsCard title={t('set.cat.title')} desc={t('set.cat.desc')}>
      <form className="setadd" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) add.mutate(); }}>
        <Field label={t('set.cat.new')} htmlFor="ct-new" error={newErr ?? undefined}>
          <input id="ct-new" className="ui-input" value={newName} maxLength={40} onChange={(e) => { setNewName(e.target.value); setNewErr(null); }} />
        </Field>
        <Button type="submit" variant="secondary" icon={Plus} disabled={!newName.trim()} loading={add.isPending}>{t('set.cat.add')}</Button>
      </form>
      {q.isLoading ? <Skeleton height={240} /> : !list.length ? <EmptyState icon={FolderTree} title={t('set.cat.empty')} /> : (
        <ul className="setlist">
          {list.map((c) => (
            <li key={c.id} className={'setlist__row' + (c.active ? '' : ' is-dim')}>
              <span className="cat-dot" style={{ background: c.color }} aria-hidden="true" />
              <div className="setlist__main">
                <strong>{c.name}</strong>
                <span className="setlist__meta">
                  <span>{t('set.cat.surveys', { count: c.surveyCount })}</span>
                  <span>{t('set.cat.templates', { count: c.templateCount })}</span>
                  <span>{t('set.cat.by', { name: c.createdBy })}</span>
                </span>
              </div>
              {c.builtIn && <Badge>{t('set.cat.builtIn')}</Badge>}
              {!c.active && <Badge>{t('set.inactive')}</Badge>}
              <Menu label={t('set.cat.menu', { name: c.name })} items={menu(c)} backLabel={t('mgr.back')} />
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!edit} title={t('set.cat.editTitle')} onClose={() => setEdit(null)} closeLabel={t('set.cancel')} width={440}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>{t('set.cancel')}</Button><Button loading={save.isPending} disabled={!form.name.trim()} onClick={() => save.mutate()}>{t('set.save')}</Button></>}>
        <div className="pform">
          <Field label={t('set.cat.name')} htmlFor="ct-name" error={err ?? undefined}>
            <input id="ct-name" className="ui-input" value={form.name} maxLength={40} onChange={(e) => { setForm({ ...form, name: e.target.value }); setErr(null); }} />
          </Field>
          <fieldset className="color-pick">
            <legend className="ui-field__label">{t('set.cat.color')}</legend>
            {CATEGORY_COLORS.map((c, i) => (
              <label key={c} className={'color-pick__item' + (c === form.color ? ' is-selected' : '')} style={{ background: c }}>
                <input type="radio" name="ct-color" className="sr-only" checked={c === form.color} onChange={() => setForm({ ...form, color: c })} />
                <span className="sr-only">{t('set.cat.colorN', { n: i + 1 })}</span>
                {c === form.color && <Check size={14} aria-hidden="true" />}
              </label>
            ))}
            {/* Serbest renk: tarayıcının kendi renk seçicisi; hazır renklerden biri değilse seçili görünür */}
            <label
              className={'color-pick__item color-pick__custom' + (!isPreset ? ' is-selected' : '')}
              style={!isPreset ? { background: form.color } : undefined}
              title={t('set.cat.customColor')}
            >
              <input type="color" className="color-pick__input" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
              <span className="sr-only">{t('set.cat.customColor')}</span>
              {!isPreset ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
            </label>
          </fieldset>
        </div>
      </Modal>

      <Modal open={!!merge} title={t('set.cat.mergeTitle', { name: merge?.name ?? '' })} onClose={() => setMerge(null)} closeLabel={t('set.cancel')} width={480}
        footer={<><Button variant="secondary" onClick={() => setMerge(null)}>{t('set.cancel')}</Button><Button disabled={!target} loading={doMerge.isPending} onClick={() => doMerge.mutate()}>{t('set.cat.merge')}</Button></>}>
        <div className="pform">
          <Field label={t('set.cat.mergeInto')} htmlFor="ct-target">
            <Select id="ct-target" className="ui-input" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })}>
              <option value="">{t('set.cat.pick')}</option>
              {targets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          {merge && target && <Note>{t('set.cat.mergeNote', { surveys: merge.surveyCount, templates: merge.templateCount, from: merge.name, to: target.name })}</Note>}
          {err && <Note tone="error">{err}</Note>}
        </div>
      </Modal>
    </SettingsCard>
  );
}
