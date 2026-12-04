// "Aksiyon kuralları": koşul gerçekleşince otomatik aksiyon açılır; yönlendirme tablosu sorumluyu seçer.
// Yönlendirme sıralıdır, ilk uyan satır kazanır; son satır (varsayılan) her zaman vardır ve silinemez.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  actionsApi, ApiError, actionRulesApi, eventFieldsApi, reportsApi, surveysApi, unitsApi,
  type ActionRoute, type ActionRouteTargetKind, type ActionRule, type ActionRuleBody,
} from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Select } from '../../components/Select';
import { Note } from '../../components/formBits';

const KEY = ['settings', 'action-rules'] as const;
const TARGETS: ActionRouteTargetKind[] = ['user', 'unit_manager', 'respondent_unit_manager', 'field_person'];
const PRIORITIES = ['low', 'medium', 'high'] as const;
const bosYol = (): ActionRoute => ({ match: { kind: 'default' }, targetKind: 'user', targetUserId: null, targetUnitId: null, targetField: null });
const bos = (): ActionRuleBody => ({
  surveyId: '', name: '', status: 'active', condition: { kind: 'low_score', threshold: 6 },
  titleTpl: '', descTpl: null, priority: 'medium', dueDays: 14, routes: [bosYol()],
});
const hedefTamam = (y: ActionRoute) =>
  (y.targetKind === 'user' ? !!y.targetUserId : y.targetKind === 'unit_manager' ? !!y.targetUnitId : y.targetKind === 'field_person' ? !!y.targetField : true) &&
  (y.match.kind === 'field' ? !!y.match.field && !!y.match.value : y.match.kind === 'unit' ? !!y.match.unitId : true);

export function ActionRules() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: KEY, queryFn: actionRulesApi.list });
  const surveys = useQuery({ queryKey: ['surveys', 'list'], queryFn: surveysApi.list });
  const fields = useQuery({ queryKey: ['settings', 'event-fields'], queryFn: eventFieldsApi.list });
  const units = useQuery({ queryKey: ['units', 'tree'], queryFn: () => unitsApi.tree() });
  const people = useQuery({ queryKey: ['actions', 'assignees', 'all'], queryFn: () => actionsApi.assignees() });
  const [form, setForm] = useState<{ id: string | null; body: ActionRuleBody } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const questions = useQuery({
    queryKey: ['reports', 'questions', form?.body.surveyId],
    queryFn: () => reportsApi.questions(form?.body.surveyId ?? ''),
    enabled: form?.body.condition.kind === 'report_low_score' && !!form?.body.surveyId,
    retry: false,
  });
  const numericQuestions = (questions.data?.items ?? []).filter(
    (q): q is typeof q & { lineage: string } => !!q.lineage && ['nps', 'scale5', 'star'].includes(q.type),
  );

  const done = () => { setErr(null); setForm(null); qc.invalidateQueries({ queryKey: KEY }); };
  const fail = (e: unknown) => {
    const f = e instanceof ApiError ? e.fields : undefined;
    setErr(t(e instanceof ApiError && e.status === 409 ? 'set.arl.nameTaken' : f?.default || f?.routes || f?.target ? 'set.arl.routesBad' : 'set.err.save'));
  };
  const save = useMutation({
    mutationFn: () => (form!.id ? actionRulesApi.update(form!.id, form!.body) : actionRulesApi.create(form!.body)),
    onSuccess: done,
    onError: fail,
  });
  const remove = useMutation({ mutationFn: (id: string) => actionRulesApi.remove(id), onSuccess: done, onError: fail });

  const body = form?.body;
  const set = (p: Partial<ActionRuleBody>) => setForm((f) => (f ? { ...f, body: { ...f.body, ...p } } : f));
  const setYol = (i: number, p: Partial<ActionRoute>) => set({ routes: body!.routes.map((y, j) => (j === i ? { ...y, ...p } : y)) });
  const tasi = (i: number, d: -1 | 1) => {
    const r = [...body!.routes];
    [r[i], r[i + d]] = [r[i + d], r[i]];
    set({ routes: r });
  };
  const unitOptions = units.data?.units.filter((u) => u.active) ?? [];
  const surveyName = (id: string) => surveys.data?.find((s) => s.id === id)?.title ?? id;
  const valid = !!body && !!body.surveyId && !!body.name.trim() && !!body.titleTpl.trim() && body.routes.every(hedefTamam);

  if (rules.isLoading) return null;

  if (form && body) {
    const specific = body.routes.slice(0, -1);
    const def = body.routes[body.routes.length - 1];
    const targetCell = (y: ActionRoute, i: number) => (
      <>
        <Select className="ui-input" aria-label={t('set.arl.target')} value={y.targetKind} onChange={(e) => setYol(i, { targetKind: e.target.value as ActionRouteTargetKind, targetUserId: null, targetUnitId: null, targetField: null })}>
          {TARGETS.map((k) => <option key={k} value={k}>{t(`set.arl.targetKind.${k}`)}</option>)}
        </Select>
        {y.targetKind === 'user' && (
          <Select className="ui-input" aria-label={t('set.arl.pickUser')} value={y.targetUserId ?? ''} onChange={(e) => setYol(i, { targetUserId: e.target.value || null })}>
            <option value="">{t('set.arl.pick')}</option>
            {people.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
        {y.targetKind === 'unit_manager' && (
          <Select className="ui-input" aria-label={t('set.arl.pickUnit')} value={y.targetUnitId ?? ''} onChange={(e) => setYol(i, { targetUnitId: e.target.value || null })}>
            <option value="">{t('set.arl.pick')}</option>
            {unitOptions.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        )}
        {y.targetKind === 'field_person' && (
          <Select className="ui-input" aria-label={t('set.arl.pickField')} value={y.targetField ?? ''} onChange={(e) => setYol(i, { targetField: e.target.value || null })}>
            <option value="">{t('set.arl.pick')}</option>
            {fields.data?.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
          </Select>
        )}
      </>
    );
    return (
      <div className="pform">
        {err && <Note tone="error">{err}</Note>}
        <Field label={t('set.arl.name')} htmlFor="arl-name"><input id="arl-name" className="ui-input" maxLength={120} value={body.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label={t('set.arl.survey')} htmlFor="arl-survey">
          <Select id="arl-survey" className="ui-input" value={body.surveyId} onChange={(e) => set({ surveyId: e.target.value })}>
            <option value="">{t('set.arl.pick')}</option>
            {surveys.data?.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </Select>
        </Field>
        <Field label={t('set.arl.condition')} htmlFor="arl-cond">
          <Select id="arl-cond" className="ui-input" value={body.condition.kind} onChange={(e) => set({ condition: e.target.value === 'low_score' ? { kind: 'low_score', threshold: 6 } : e.target.value === 'report_low_score' ? { kind: 'report_low_score', threshold: 6, minN: 10, lineage: '' } : { kind: 'follow_up_yes' } })}>
            <option value="low_score">{t('set.arl.cond.low_score')}</option>
            <option value="follow_up_yes">{t('set.arl.cond.follow_up_yes')}</option>
            <option value="report_low_score">{t('set.arl.cond.report_low_score')}</option>
          </Select>
        </Field>
        {body.condition.kind === 'report_low_score' && (() => {
          const c = body.condition;
          return (
            <>
              <Field label={t('set.arl.question')} hint={t('set.arl.questionHint')} htmlFor="arl-q">
                <Select id="arl-q" className="ui-input" value={c.lineage} onChange={(e) => set({ condition: { ...c, lineage: e.target.value } })}>
                  <option value="">{t('set.arl.pick')}</option>
                  {numericQuestions.map((q) => <option key={q.lineage} value={q.lineage}>{q.text}</option>)}
                </Select>
              </Field>
              <Field label={t('set.arl.threshold')} hint={t('set.arl.thresholdHint')} htmlFor="arl-th">
                <input id="arl-th" className="ui-input" type="number" min={0} max={10} step={0.5} value={c.threshold} onChange={(e) => set({ condition: { ...c, threshold: Number(e.target.value) } })} />
              </Field>
              <Field label={t('set.arl.minN')} hint={t('set.arl.minNHint')} htmlFor="arl-minn">
                <input id="arl-minn" className="ui-input" type="number" min={5} max={10000} step={1} value={c.minN} onChange={(e) => set({ condition: { ...c, minN: Number(e.target.value) } })} />
              </Field>
            </>
          );
        })()}
        {body.condition.kind === 'low_score' && (
          <Field label={t('set.arl.threshold')} hint={t('set.arl.thresholdHint')} htmlFor="arl-th">
            <input id="arl-th" className="ui-input" type="number" min={0} max={10} step={0.5} value={body.condition.threshold} onChange={(e) => set({ condition: { kind: 'low_score', threshold: Number(e.target.value) } })} />
          </Field>
        )}
        <Field label={t('set.arl.title2')} htmlFor="arl-title"><input id="arl-title" className="ui-input" maxLength={200} value={body.titleTpl} onChange={(e) => set({ titleTpl: e.target.value })} /></Field>
        <Field label={t('set.arl.descr')} htmlFor="arl-desc"><textarea id="arl-desc" className="ui-input" rows={3} value={body.descTpl ?? ''} onChange={(e) => set({ descTpl: e.target.value || null })} /></Field>
        <div className="evmap">
          <Field label={t('set.arl.priority')} htmlFor="arl-pr">
            <Select id="arl-pr" className="ui-input" value={body.priority} onChange={(e) => set({ priority: e.target.value as ActionRuleBody['priority'] })}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{t(`set.arl.prio.${p}`)}</option>)}
            </Select>
          </Field>
          <Field label={t('set.arl.dueDays')} htmlFor="arl-due"><input id="arl-due" className="ui-input" type="number" min={1} max={365} value={body.dueDays} onChange={(e) => set({ dueDays: Number(e.target.value) })} /></Field>
        </div>
        <fieldset className="pform__groups">
          <legend>{t('set.arl.routes')}</legend>
          <p className="muted small">{t('set.arl.routesHint')}</p>
          {specific.map((y, i) => (
            <div key={i} className="evmap">
              <Select className="ui-input" aria-label={t('set.arl.matchKind')} value={y.match.kind === 'unit' ? 'unit' : 'field'} onChange={(e) => setYol(i, { match: e.target.value === 'unit' ? { kind: 'unit', unitId: '' } : { kind: 'field', field: '', value: '' } })}>
                <option value="field">{t('set.arl.match.field')}</option>
                <option value="unit">{t('set.arl.match.unit')}</option>
              </Select>
              {y.match.kind === 'field' && (
                <>
                  <Select className="ui-input" aria-label={t('set.arl.pickField')} value={y.match.field} onChange={(e) => setYol(i, { match: { kind: 'field', field: e.target.value, value: (y.match as { value: string }).value } })}>
                    <option value="">{t('set.arl.pick')}</option>
                    {fields.data?.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}
                  </Select>
                  <input className="ui-input" aria-label={t('set.arl.value')} placeholder={t('set.arl.value')} value={y.match.value} onChange={(e) => setYol(i, { match: { kind: 'field', field: (y.match as { field: string }).field, value: e.target.value } })} />
                </>
              )}
              {y.match.kind === 'unit' && (
                <Select className="ui-input" aria-label={t('set.arl.pickUnit')} value={y.match.unitId} onChange={(e) => setYol(i, { match: { kind: 'unit', unitId: e.target.value } })}>
                  <option value="">{t('set.arl.pick')}</option>
                  {unitOptions.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
              )}
              {targetCell(y, i)}
              <Button variant="ghost" icon={ArrowUp} aria-label={t('set.arl.up')} disabled={i === 0} onClick={() => tasi(i, -1)} />
              <Button variant="ghost" icon={ArrowDown} aria-label={t('set.arl.down')} disabled={i === specific.length - 1} onClick={() => tasi(i, 1)} />
              <Button variant="ghost" icon={Trash2} aria-label={t('set.arl.removeRoute')} onClick={() => set({ routes: body.routes.filter((_, j) => j !== i) })} />
            </div>
          ))}
          <div className="evmap">
            <span className="muted small">{t('set.arl.default')}</span>
            {targetCell(def, body.routes.length - 1)}
          </div>
          <Button variant="secondary" icon={Plus} onClick={() => set({ routes: [...specific, { ...bosYol(), match: { kind: 'field', field: '', value: '' } }, def] })}>{t('set.arl.addRoute')}</Button>
        </fieldset>
        <label className="wz-check">
          <input type="checkbox" checked={body.status === 'paused'} onChange={(e) => set({ status: e.target.checked ? 'paused' : 'active' })} />
          <span>{t('set.arl.paused')}</span>
        </label>
        <div className="setbtns">
          <Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>{t('set.arl.save')}</Button>
          <Button variant="ghost" onClick={() => { setErr(null); setForm(null); }}>{t('set.arl.cancel')}</Button>
        </div>
      </div>
    );
  }

  const list: ActionRule[] = rules.data ?? [];
  return (
    <div className="pform">
      {err && <Note tone="error">{err}</Note>}
      {!list.length && <p className="muted small">{t('set.arl.empty')}</p>}
      <ul className="evtypes">
        {list.map((r) => (
          <li key={r.id} className="evtypes__row">
            <span className="evtypes__name">{r.name}</span>
            <span className="muted small">{surveyName(r.surveyId)} · {t(`set.arl.cond.${r.condition.kind}`)}{r.status === 'paused' ? ` · ${t('set.arl.pausedTag')}` : ''}</span>
            <Button variant="ghost" icon={Pencil} aria-label={t('set.arl.edit')} onClick={() => { setErr(null); const { id, ...b } = r; setForm({ id, body: b }); }} />
            <Button variant="ghost" icon={Trash2} aria-label={t('set.arl.remove')} loading={remove.isPending && remove.variables === r.id} onClick={() => remove.mutate(r.id)} />
          </li>
        ))}
      </ul>
      <div className="setbtns">
        <Button icon={Plus} onClick={() => { setErr(null); setForm({ id: null, body: bos() }); }}>{t('set.arl.add')}</Button>
      </div>
    </div>
  );
}
