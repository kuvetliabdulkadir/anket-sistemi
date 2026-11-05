// Kırılım hesabı (sahte sunucu): Birim (ağaçta inilebilir), Bayi, Kişi türü. Yalnız önceden tanımlı kırılımlar.
// Gizlilik: cevabı eşik altındaki grup "Yetersiz yanıt" (sayı ve değer yok). Tek bir grup gizlendiyse
// toplamdan çıkarılarak bulunmasın diye en küçük görünen grup da "tamamlayıcı" olarak gizlenir.
import type { BreakdownDim, BreakdownQuery, BreakdownResult, BreakdownRow } from '../../reports';
import { units } from '../data/org';
import type { RespondentType, StoredResponse } from '../data/responses';
import type { Selection } from './reportStore';
import { measureQuestions, measures, measureValue } from './reportSummary';

const TYPE_LABEL: Record<RespondentType, string> = { employee: 'Çalışan', customer: 'Müşteri', stakeholder: 'Paydaş' };
const ROOT = 'u1';

const childrenOf = (id: string) => units.filter((u) => u.parentId === id);
function subtree(id: string): Set<string> {
  const out = new Set([id]);
  childrenOf(id).forEach((c) => subtree(c.id).forEach((x) => out.add(x)));
  return out;
}
function pathTo(id: string): { id: string; label: string }[] {
  const u = units.find((x) => x.id === id);
  if (!u) return [];
  return [...(u.parentId ? pathTo(u.parentId) : []), { id: u.id, label: u.name }];
}

interface Group {
  id: string;
  label: string;
  rs: StoredResponse[];
  hasChildren: boolean;
}

function groups(dim: BreakdownDim, rs: StoredResponse[], parentId: string): Group[] {
  if (dim === 'personType') {
    return (Object.keys(TYPE_LABEL) as RespondentType[]).map((t) => ({ id: t, label: TYPE_LABEL[t], rs: rs.filter((r) => r.personType === t), hasChildren: false }));
  }
  if (dim === 'dealer') {
    return units.filter((u) => u.type === 'dealer').map((u) => ({ id: u.id, label: u.name, rs: rs.filter((r) => r.dealerId === u.id), hasChildren: false }));
  }
  return childrenOf(parentId).map((u) => {
    const ids = subtree(u.id);
    return { id: u.id, label: u.name, rs: rs.filter((r) => ids.has(r.unitId)), hasChildren: childrenOf(u.id).length > 0 };
  });
}

export function breakdown(sel: Selection, q: BreakdownQuery): BreakdownResult {
  const { survey: s, threshold } = sel;
  const ms = measures(s.sections);
  const measure = ms.find((m) => m.id === q.measure) ?? ms[0];
  const qs = measure ? measureQuestions(s.sections, measure.id) : [];
  const rs = sel.responses;
  const dims: BreakdownDim[] = ['unit'];
  if (rs.some((r) => r.dealerId)) dims.push('dealer');
  if (new Set(rs.map((r) => r.personType)).size > 1) dims.push('personType');
  const dim = dims.includes(q.dim) ? q.dim : 'unit';

  // Birim ağacında inilen düğüm: yalnız eşik üstündeki düğüme inilebilir
  const parentId = dim === 'unit' && q.parentId && units.some((u) => u.id === q.parentId) ? q.parentId : ROOT;
  const scope = dim === 'unit' ? rs.filter((r) => subtree(parentId).has(r.unitId)) : rs;
  const list = groups(dim, scope, parentId).filter((g) => g.rs.length > 0);

  const rows: BreakdownRow[] = list.map((g) => {
    const few = g.rs.length < threshold;
    return {
      id: g.id, label: g.label, n: few ? null : g.rs.length, value: few ? null : measureValue(qs, g.rs),
      hidden: few ? 'insufficient' : null, hasChildren: !few && g.hasChildren,
    };
  });
  // Tek gizli grup varsa tamamlayıcı hücre: en küçük görünen grup da gizlenir
  if (rows.filter((r) => r.hidden).length === 1) {
    const visible = rows.filter((r) => !r.hidden).sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
    if (visible[0]) Object.assign(visible[0], { n: null, value: null, hidden: 'complement', hasChildren: false });
  }
  const tooSmall = scope.length < threshold;
  return {
    dims,
    measures: ms,
    kind: measure?.kind ?? 'avg',
    path: dim === 'unit' ? pathTo(parentId) : [],
    rows: rows.sort((a, b) => (a.hidden ? 1 : 0) - (b.hidden ? 1 : 0) || (b.value ?? 0) - (a.value ?? 0)),
    total: { n: tooSmall ? null : scope.length, value: tooSmall ? null : measureValue(qs, scope) },
  };
}
