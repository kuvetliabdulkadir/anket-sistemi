// "Kim ne cevap verdi" penceresi (soru bazlı döküm): sorunun her cevabı için o cevabı veren kişiler.
// Yalnız İSİMLİ ankette ve "Soru bazlı döküm" yetkisiyle açılır; her açılış sunucuda işlem loguna yazılır.
// "Kişi bazlı döküm" yetkisi de varsa isim tıklanır: Kişiler sekmesi o kişinin cevaplarıyla açılır.
// İçerik gerekçe kapısının arkasında (K6).
import { useSearchParams } from 'react-router';
import type { QuestionResult } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState, Modal, Skeleton } from '@anket/ui';
import { useQuestionRespondents } from '../../queries';
import { SensitiveGate } from '../../sensitive/SensitiveGate';
import {
  hassasHataAnahtari,
  kapiHatasi,
  useSensitiveAccess,
  useSensitiveQueryError,
  type SensitiveAccess,
} from '../../sensitive/useSensitiveAccess';

interface Props {
  q: QuestionResult;
  surveyId: string;
  waveId: string | null;
  /** İsme tıklayınca kişinin tüm cevaplarına geçilebilir mi */
  canPerson: boolean;
  onClose: () => void;
}

export function WhoAnswered(props: Props) {
  const { t } = useTranslation('panel');
  // Gerekçe/kod penceresi kapatılınca bu pencere de kapanır (boş kalmasın)
  const access = useSensitiveAccess(props.surveyId, { onCancel: props.onClose });
  return (
    <Modal open title={t('reports.who.title', { no: props.q.no })} onClose={props.onClose} closeLabel={t('actions.close', { ns: 'common' })} width={560}>
      <SensitiveGate access={access} what="who">
        {() => <Groups {...props} access={access} />}
      </SensitiveGate>
    </Modal>
  );
}

function Groups({ q, surveyId, waveId, canPerson, access }: Props & { access: SensitiveAccess }) {
  const { t } = useTranslation('panel');
  const [, setSp] = useSearchParams();
  const toPerson = (id: string) =>
    setSp((prev) => {
      const n = new URLSearchParams(prev);
      n.set('sekme', 'kisiler');
      n.set('kisi', id);
      return n;
    });
  const { data, isLoading, isError, error, refetch } = useQuestionRespondents(surveyId, q.id, waveId, access.justification);
  const kapida = useSensitiveQueryError(access, error, refetch);
  const groups = data ? [...data.groups, ...(data.skipped.length ? [{ label: t('reports.who.skipped'), people: data.skipped }] : [])] : [];

  return (
      <div className="who">
        <p className="who__q">{q.text}</p>
        <p className="muted small">{t('reports.who.note')}</p>
        {isLoading || kapida ? (
          <Skeleton height={220} />
        ) : (isError && !kapiHatasi(error)) || !data ? (
          <ErrorState title={t(hassasHataAnahtari(error, 'reports.who.loadError'))} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
        ) : (
          groups.map((g) => (
            <section key={g.label} className="who__group">
              <h3 className="who__label">{g.label}<span className="muted small">{t('reports.who.count', { count: g.people.length })}</span></h3>
              <ul className="who__people">
                {g.people.map((p) => (
                  <li key={p.id}>
                    {canPerson ? <button type="button" className="table__link pp__name" onClick={() => toPerson(p.id)}>{p.name}</button> : p.name}
                    <span className="muted small">{p.unit}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
  );
}
