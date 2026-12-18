import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { automationsApi, eventTypesApi, type Channel, type EventOverview, type RuleConfig } from '@anket/api';
import { useRule } from '../../dispatches/auto/queries';
import { formatUpdatedAt } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { useMe } from '../../auth';
import { EventLogTab } from '../../dispatches/auto/detail/EventLogTab';
import { useWizardMeta } from '../../dispatches/queries';
import { kanalDurumlari, kanalTasi } from '../../dispatches/wizard/state';
import { SettingsCard } from '../SettingsCard';
import { ArrowLeft, Search } from 'lucide-react';
import { Note } from '../../components/formBits';

const key = ['settings', 'event-overview'];
const active = (item: EventOverview) => item.rules.some(r => r.status === 'active');

const names: Record<Channel, string> = { sms: 'SMS', email: 'E-posta', whatsapp: 'WhatsApp' };
const order: Channel[] = ['sms', 'email', 'whatsapp'];

function DeliveryPlan({ config, channels }: { config: RuleConfig; channels: Channel[] }) {
  const { delay, frequencyDays, recentDays, reminder } = config;
  const when = delay.kind === 'hours' ? `İşlemden ${delay.hours} saat sonra`
    : delay.kind === 'nextDay' ? `Ertesi gün ${delay.time}` : `${delay.days} gün sonra ${delay.time}`;
  const all = config.sendMode === 'all';
  return <div className="ev-plan">
    <div className="ev-route" aria-live="polite">
      <strong>{!channels.length ? 'Bir kanal seçin' : channels.length === 1 ? 'Yalnızca ' + names[channels[0]]
        : channels.map(c => names[c]).join(all ? ' + ' : ' → ')}</strong>
      {channels.length > 1 && <span>{all ? 'Uygun kanalların hepsinden gönderilir.' : 'İlk uygun kanaldan gönderilir. Teslim edilemezse hata türüne göre sıradaki uygun kanal denenir.'}</span>}
    </div>
    <dl>
      <div><dt>İlk davet</dt><dd>{when}</dd></div>
      <div><dt>Aynı kişiye</dt><dd>{frequencyDays ? `${frequencyDays} günde en fazla 1 davet` : 'Sıklık sınırı yok'}</dd></div>
      <div><dt>Yanıt gelmezse</dt><dd>{reminder.enabled ? `${reminder.afterDays} gün sonra 1 hatırlatma` : 'Hatırlatma yok'}</dd></div>
    </dl>
    {!!recentDays && <small>Son {recentDays} günde başka anket alanlara davet gönderilmez.</small>}
  </div>;
}

function RuleHistory({ rule, label }: { rule: EventOverview['rules'][number]; label: string }) {
  const detail = useRule(rule.id);
  return <section className="ev-history">
    <div className="ev-history__title">
      <strong>{rule.title || rule.name}</strong>
      <Link to={`/gonderimler/otomatik/${rule.id}`}>Kuralı görüntüle</Link>
    </div>
    {rule.status !== 'active' && <Note>{rule.status === 'paused' ? 'Kural duraklatıldı. Yeni işlemler için davet gönderilmiyor.' : 'Bu kural taslak. Davet gönderilmiyor.'}</Note>}
    {detail.data && <DeliveryPlan config={detail.data.config} channels={detail.data.config.channels} />}
    {detail.isError && <p>Kanal bilgileri yüklenemedi.</p>}
    <strong>Gönderim geçmişi</strong>
    <EventLogTab ruleId={rule.id} currentEvent={label} />
  </section>;
}

function BindSurvey({ item, close }: { item: EventOverview; close: () => void }) {
  const qc = useQueryClient();
  const me = useMe();
  const wizard = useWizardMeta();
  const meta = useQuery({ queryKey: ['automations', 'meta'], queryFn: automationsApi.meta });
  const [surveyId, select] = useState('');
  const surveys = wizard.data?.surveys.filter(s => s.privacy === 'named' && (s.status === 'active' || s.status === 'scheduled')) ?? [];
  const [query, setQuery] = useState('');
  const filtered = surveys.filter(s => s.title.toLocaleLowerCase('tr').includes(query.trim().toLocaleLowerCase('tr')));
  const channelState = wizard.data && kanalDurumlari(wizard.data, me.data);
  const wa = wizard.data?.waTemplates.find(x => x.isDefault) ?? wizard.data?.waTemplates[0];
  const available = order.filter(c => channelState?.[c] === 'ok' && (c !== 'whatsapp' || wa));
  const [selection, setSelection] = useState<Channel[] | null>(null);
  const channels = selection ?? available.slice(0, 1);
  const valid = channels.length > 0 && channels.every(c => available.includes(c));
  const save = useMutation({
    mutationFn: async () => {
      const survey = surveys.find(s => s.id === surveyId);
      if (!survey || !meta.data || !valid) throw new Error();
      const latest = await eventTypesApi.overview();
      if (latest.some(x => x.code === item.code && active(x))) {
        await qc.invalidateQueries({ queryKey: key });
        return;
      }
      await automationsApi.create({
        ...meta.data.defaults, name: (item.label + ' · ' + survey.title).slice(0, 80),
        surveyId, eventType: item.code, channels, sendMode: 'sequential',
        waTemplateId: channels.includes('whatsapp') ? wa?.id ?? null : null,
        smsText: 'Merhaba {ad}, işleminizle ilgili kısa anketimize katılır mısınız? {link}',
      }, true);
    },
    onSuccess: async () => {
      await Promise.all([key, ['automations'], ['settings', 'event-types']].map(queryKey => qc.invalidateQueries({ queryKey })));
      close();
    },
  });
  if (wizard.isError || meta.isError) return <Note tone="error">Anketler yüklenemedi.</Note>;
  if (!wizard.data || !meta.data) return <p>Yükleniyor…</p>;
  if (!surveys.length) return <p>Bağlamak için önce <Link to="/anketler">isimli bir anket yayınlayın</Link>.</p>;
  if (!available.length) return <Note tone="warn">Kullanılabilir gönderim kanalı yok. Kanal ayarlarını ve yetkilerinizi kontrol edin.</Note>;
  return (
    <div className="pform">
      <fieldset className="ev-options" disabled={save.isPending}>
        <legend>Bağlanacak anket</legend>
        <label className="ev-search">
          <Search size={16} aria-hidden="true" />
          <input aria-label="Anket ara" className="ui-input" placeholder="Anket adına göre ara" value={query}
            onChange={e => { setQuery(e.target.value); select(''); }} />
        </label>
        <div className="ev-surveys">
          {filtered.map(s => (
            <label className="ev-option" key={s.id}>
              <input type="radio" name="event-survey" value={s.id} checked={surveyId === s.id} onChange={() => select(s.id)} />
              <span>{s.title}<small>Sürüm {s.version} · {s.questionCount} soru{s.status === 'scheduled' && ' · Planlandı'}</small></span>
            </label>
          ))}
          {!filtered.length && <p className="muted small">Aramanızla eşleşen anket yok.</p>}
        </div>
      </fieldset>
      <fieldset className="ev-options" disabled={save.isPending}>
        <legend>Gönderim kanalları</legend>
        <div className="ev-channels">
          {[...channels, ...order.filter(c => !channels.includes(c))].map(c => {
            const index = channels.indexOf(c);
            const enabled = available.includes(c);
            return <div className="ev-channel" key={c}>
              <label className="ev-option">
                <input type="checkbox" checked={index >= 0} disabled={!enabled && index < 0}
                onChange={() => setSelection(index >= 0 ? channels.filter(k => k !== c) : [...channels, c])} />
                <span>{channels.length > 1 && index >= 0 ? (index + 1) + '. ' : ''}{names[c]}{!enabled && <small>{channelState?.[c] === 'perm' ? 'Yetki yok' : c === 'whatsapp' && channelState?.[c] === 'ok' ? 'Onaylı şablon yok' : 'Kanal kapalı'}</small>}</span>
              </label>
              {index > 0 && <button type="button" className="icon-btn" aria-label={names[c] + ' kanalını öne al'} title="Öne al" onClick={() => setSelection(kanalTasi(channels, c, -1))}><ArrowLeft size={16} /></button>}
            </div>;
          })}
        </div>
        {available.length > 1 && channels.length === 1 && <small className="muted">Yedek kanal eklemek için bir kanal daha seçin.</small>}
      </fieldset>
      <DeliveryPlan config={{ ...meta.data.defaults, sendMode: 'sequential' }} channels={channels} />

      {save.isError && <Note tone="error">Bağlantı kurulamadı. Anketin yayın durumunu ve kanal ayarlarını kontrol edin.</Note>}
      <div className="setbtns">
        <Button disabled={!surveyId || !valid} loading={save.isPending} onClick={() => save.mutate()}>Bağla ve etkinleştir</Button>
        <Button variant="ghost" disabled={save.isPending} onClick={close}>Vazgeç</Button>
      </div>
    </div>
  );
}

export function EventOverviewCard() {
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: (item: EventOverview) => eventTypesApi.archive(item.code, !item.archived),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: key });
      setSelected('');
    },
  });
  const q = useQuery({ queryKey: key, queryFn: eventTypesApi.overview, refetchOnMount: 'always', refetchInterval: 30000 });
  const [selected, setSelected] = useState('');
  const [archive, setArchive] = useState(false);
  const [search, setSearch] = useState('');
  const old = (x: EventOverview) => !active(x) && x.archived;
  const items = q.data ?? [];
  const archived = items.filter(old).length;
  const visible = items.filter(x => old(x) === archive && x.label.toLocaleLowerCase('tr').includes(search.trim().toLocaleLowerCase('tr')));
  return (
    <SettingsCard title="İşlemler ve anketler" desc="Şirket sisteminden veya dosyadan gelen işlemler burada otomatik oluşur." loading={q.isPending}>
      {move.isError && <Note tone="error">Arşiv tercihi kaydedilemedi.</Note>}
      {q.isError && <Note tone="error">İşlemler alınamadı.</Note>}
      {!items.length && !q.isError && <p>Henüz işlem gelmedi. <Link to="/ayarlar/entegrasyonlar">Sisteminizi bağlayın</Link> veya aşağıdan dosya yükleyin.</p>}
      {!!items.length && <>
        <div className="setbtns">
          <div className="ev-period">
            <Button variant="ghost" size="sm" aria-pressed={!archive} onClick={() => setArchive(false)}>Güncel ({items.length - archived})</Button>
            <Button variant="ghost" size="sm" aria-pressed={archive} onClick={() => setArchive(true)}>Eski işlemler ({archived})</Button>
          </div>
          {items.length > 5 && <input className="ui-input" aria-label="İşlem ara" placeholder="İşlem ara" value={search} onChange={e => setSearch(e.target.value)} />}
        </div>
        {archive && <p className="muted small">30 gündür kullanılmayan veya arşivlediğiniz işlemler. Yeni veri geldiğinde güncel listeye dönerler.</p>}
        {!visible.length && <p className="muted small">Bu görünümde işlem yok.</p>}
        {!!visible.length && <div className="table-wrap ev-grid"><table className="table">
          <thead><tr><th>İşlem türü</th><th>Gelen işlem</th><th>Bağlı anket</th><th>Durum</th></tr></thead>
          <tbody>{visible.map(item => (
            <tr key={item.code}>
              <td><button className="link-btn" aria-expanded={selected === item.code} onClick={() => setSelected(selected === item.code ? '' : item.code)}>{item.label}</button></td>
              <td>{item.count.toLocaleString('tr')}</td>
              <td><div className="ev-links">{item.rules.map(r => <div className="ev-rule" key={r.id}>
                {r.own ? <Link to={`/gonderimler/otomatik/${r.id}`}>{r.title || r.name}</Link> : <strong>{r.title || r.name}</strong>}
                <span className="ev-rule__info">{r.name}{r.status === 'paused' ? ' · Duraklatıldı' : r.status === 'draft' ? ' · Taslak' : ' · Aktif'}</span>
              </div>)}
                {!active(item) && <Button size="sm" variant="secondary" onClick={() => setSelected(item.code)}>Anket bağla</Button>}
              </div></td>
              <td><Badge tone={active(item) ? 'success' : 'warning'}>{active(item) ? 'Aktif' : 'Bekliyor'}</Badge></td>
            </tr>
          ))}</tbody>
        </table></div>}
        {visible.filter(x => x.code === selected).map(item => (
          <div className="ev-inspect pform" key={item.code}>
            <strong>{item.label}</strong>
            <span className="muted small">Son işlem · {formatUpdatedAt(item.lastAt)}</span>
            {!!item.fields.length && <span>Ek alanlar · {item.fields.join(', ')}</span>}
            {item.rules.map(r => r.own && <RuleHistory key={r.id} rule={r} label={item.label} />)}
            {!active(item) &&
              <Button variant="secondary" size="sm" loading={move.isPending} onClick={() => move.mutate(item)}>{archive ? 'Güncel listeye al' : 'Eski işlemlere taşı'}</Button>}
            {!active(item) && <BindSurvey item={item} close={() => setSelected('')} />}
          </div>
        ))}
      </>}
    </SettingsCard>
  );
}
