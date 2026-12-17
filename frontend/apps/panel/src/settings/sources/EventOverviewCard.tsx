import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { automationsApi, eventTypesApi, type EventOverview } from '@anket/api';
import { formatDateTime } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { useMe } from '../../auth';
import { EventLogTab } from '../../dispatches/auto/detail/EventLogTab';
import { useWizardMeta } from '../../dispatches/queries';
import { kanalDurumlari } from '../../dispatches/wizard/state';
import { SettingsCard } from '../SettingsCard';
import { Search } from 'lucide-react';
import { Note } from '../../components/formBits';

const key = ['settings', 'event-overview'];
const active = (item: EventOverview) => item.rules.some(r => r.status === 'active');

function BindSurvey({ item, close }: { item: EventOverview; close: () => void }) {
  const qc = useQueryClient();
  const me = useMe();
  const wizard = useWizardMeta();
  const meta = useQuery({ queryKey: ['automations', 'meta'], queryFn: automationsApi.meta });
  const [surveyId, select] = useState('');
  const surveys = wizard.data?.surveys.filter(s => s.status === 'active' || s.status === 'scheduled') ?? [];
  const [query, setQuery] = useState('');
  const filtered = surveys.filter(s => s.title.toLocaleLowerCase('tr').includes(query.trim().toLocaleLowerCase('tr')));
  const channelState = wizard.data && kanalDurumlari(wizard.data, me.data);
  const channel = channelState?.sms === 'ok' ? 'sms' : channelState?.email === 'ok' ? 'email' : channelState?.whatsapp === 'ok' ? 'whatsapp' : null;
  const save = useMutation({
    mutationFn: async () => {
      const survey = surveys.find(s => s.id === surveyId);
      if (!survey || !meta.data || !channel) throw new Error();
      const latest = await eventTypesApi.overview();
      if (latest.some(x => x.code === item.code && active(x))) {
        await qc.invalidateQueries({ queryKey: key });
        return;
      }
      await automationsApi.create({
        ...meta.data.defaults, name: (item.label + ' · ' + survey.title).slice(0, 80),
        surveyId, eventType: item.code, channels: [channel],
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
  if (!surveys.length) return <p>Bağlamak için önce <Link to="/anketler">bir anket yayınlayın</Link>.</p>;
  if (!channel) return <Note tone="warn">Kullanılabilir gönderim kanalı yok. Kanal ayarlarını ve yetkilerinizi kontrol edin.</Note>;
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
      <p className="muted small">Yeni işlemlerde {channel === 'sms' ? 'SMS' : channel === 'email' ? 'e-posta' : 'WhatsApp'} ile ertesi gün 10.00’da davet gönderilir. Aynı kişiye 30 günde bir gönderilir. İki gün sonra bir hatırlatma yapılır.</p>
      {save.isError && <Note tone="error">Bağlantı kurulamadı. Anketin yayın durumunu ve kanal ayarlarını kontrol edin.</Note>}
      <div className="setbtns">
        <Button disabled={!surveyId} loading={save.isPending} onClick={() => save.mutate()}>Bağla ve etkinleştir</Button>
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
  const q = useQuery({ queryKey: key, queryFn: eventTypesApi.overview, refetchInterval: 30000 });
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
            <span className="muted small">Son işlem · {formatDateTime(item.lastAt)}</span>
            {!!item.fields.length && <span>Ek alanlar · {item.fields.join(', ')}</span>}
            {item.rules.map(r => r.own && <div key={r.id}>
              <strong>{r.title || 'Taslak'} · Gönderim geçmişi</strong>
              <EventLogTab ruleId={r.id} />
            </div>)}
            {!active(item) &&
              <Button variant="secondary" size="sm" loading={move.isPending} onClick={() => move.mutate(item)}>{archive ? 'Güncel listeye al' : 'Eski işlemlere taşı'}</Button>}
            {!active(item) && <BindSurvey item={item} close={() => setSelected('')} />}
          </div>
        ))}
      </>}
    </SettingsCard>
  );
}
