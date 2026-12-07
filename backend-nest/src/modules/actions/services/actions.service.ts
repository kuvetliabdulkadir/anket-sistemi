// Aksiyonların iş kuralları (Faz 6 / 6.2). Sözleşme: frontend/packages/api/src/actions.ts (6.5).
//
// Yetki (plan K1–K3):
//   - Her uç action.view ister (denetleyicide). Görme kuralı repository'de (gorunur).
//   - Açma / düzenleme / takipçi / iptal: action.manage VE aksiyonun birimi kapsamında
//     (birimsizse sınırsız kapsam). Takipçi olmak düzenleme yetkisi vermez.
//   - Durum değiştirme: yönetici ya da sorumlu (sorumlu iptal edemez).
//   - Not ekleme: yönetici, sorumlu ya da takipçi.
//   - Sorumlu / takipçi adayı: etkin, aksiyon izni olan, birimi kapsamında gören kullanıcı (G3).
// Not metni işlem loguna yazılmaz (act.updates'te kalır); logda yalnız olay ve alan adları.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import { scopeCovers, type Scope } from '../../auth/lib/scope.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { ReportBreakdownService } from '../../reports/services/report-breakdown.service.js';
import type {
  ActionBodyDto,
  ActionFollowersDto,
  ActionNoteDto,
  ActionStateDto,
} from '../dto/action.dto.js';
import {
  DURUMLAR,
  degisiklikler,
  bugunIstanbul,
  gecerliGun,
  gecisHatasi,
  type AksiyonDurumu,
} from '../lib/action-rules.js';
import { ActionNotifyService } from './action-notify.service.js';
import {
  ActionsRepository,
  type AksiyonDetayi,
  type AksiyonSatiri,
} from '../repositories/actions.repository.js';

const hata = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'ACTION_NOT_FOUND'),
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

const ID = /^\d{1,18}$/;

interface Kim {
  user: SessionUser;
  scope: Scope;
  manage: boolean;
  /** report.view: puanlar rapordan gelir */
  rapor: boolean;
}

@Injectable()
export class ActionsService {
  constructor(
    private readonly repo: ActionsRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
    private readonly raporlar: ReportBreakdownService,
    private readonly bildirim: ActionNotifyService,
  ) {}

  private async kim(user: SessionUser): Promise<Kim> {
    const y = await this.perms.forUser(user.userId, user.isSuperAdmin);
    return {
      user,
      scope: y.scope,
      manage: y.permissions.includes('action.manage'),
      rapor: y.permissions.includes('report.view'),
    };
  }

  /** Birim kapsamda mı (birimsiz = yalnız sınırsız kapsam). */
  private kapsamda(scope: Scope, unitPath: string | null): boolean {
    return unitPath ? scopeCovers(scope, unitPath) : scope.allUnits;
  }

  /** G3: sorumlu / takipçi olabilir mi. */
  private async aday(
    tenantId: string,
    userId: string,
    unitPath: string | null,
  ): Promise<string | null> {
    const u = await this.repo.user(tenantId, userId);
    if (!u || !u.active) return null;
    const y = await this.perms.forUser(u.id, u.is_super_admin);
    const izin =
      y.permissions.includes('action.view') ||
      y.permissions.includes('action.manage');
    if (!izin) return null;
    if (unitPath && !scopeCovers(y.scope, unitPath)) return null;
    return u.name;
  }

  // --- Okuma ---

  async list(
    user: SessionUser,
    q: {
      state?: string;
      overdue?: string;
      owner?: string;
      unit?: string;
      survey?: string;
      q?: string;
      page?: string;
    },
  ) {
    const k = await this.kim(user);
    const states = (q.state ?? '')
      .split(',')
      .filter((s): s is AksiyonDurumu =>
        (DURUMLAR as readonly string[]).includes(s),
      );
    const ownerId =
      q.owner === 'me'
        ? user.userId
        : q.owner && ID.test(q.owner)
          ? q.owner
          : undefined;
    let unitPath: string | undefined;
    if (q.unit) {
      const u = await this.repo.unit(user.tenantId, q.unit);
      if (!u) return { items: [], total: 0 };
      unitPath = u.path;
    }
    const sayfa = Math.max(1, Number(q.page) || 1);
    const limit = 50;
    const { rows, total } = await this.repo.list(
      user.tenantId,
      user.userId,
      k.scope,
      {
        states,
        overdue: q.overdue === '1' || q.overdue === 'true',
        ownerId,
        unitPath,
        surveyId: q.survey && ID.test(q.survey) ? q.survey : undefined,
        q: q.q?.trim().slice(0, 100) || undefined,
        limit,
        offset: (sayfa - 1) * limit,
      },
    );
    return {
      items: rows.map((r) => this.satir(r)),
      total,
      page: sayfa,
      pageSize: limit,
    };
  }

  async get(user: SessionUser, id: string) {
    const k = await this.kim(user);
    const d = await this.repo.detail(user.tenantId, id, user.userId, k.scope);
    if (!d) throw hata.notFound();
    return this.detay(k, d);
  }

  /** Atanabilir kişiler (sorumlu / takipçi seçimi). `unitId` boşsa birimsiz aksiyon için. */
  async assignees(user: SessionUser, unitId?: string) {
    const k = await this.kim(user);
    if (!k.manage) throw hata.forbidden();
    let path: string | null = null;
    if (unitId) {
      const u = await this.repo.unit(user.tenantId, unitId);
      if (!u || !this.kapsamda(k.scope, u.path))
        throw hata.validation({ unitId: 'scope' });
      path = u.path;
    }
    const out: { id: string; name: string }[] = [];
    for (const u of await this.repo.activeUsers(user.tenantId)) {
      if (await this.aday(user.tenantId, u.id, path))
        out.push({ id: u.id, name: u.name });
    }
    return out;
  }

  // --- Yazma ---

  async create(user: SessionUser, b: ActionBodyDto, ip: string | null) {
    const k = await this.kim(user);
    if (!k.manage) throw hata.forbidden();
    const v = await this.dogrula(k, b);

    // Bağlam: anket / gönderim / soru tutarlı olmalı
    const f: Record<string, string> = {};
    const surveyId = b.surveyId || null;
    const waveId = b.waveId || null;
    const lineage = b.questionLineageId || null;
    if (surveyId && !(await this.repo.surveyExists(user.tenantId, surveyId)))
      f.surveyId = 'notFound';
    if ((waveId || lineage) && !surveyId) f.surveyId = 'required';
    if (surveyId && waveId && !(await this.repo.waveOfSurvey(surveyId, waveId)))
      f.waveId = 'notFound';
    if (
      surveyId &&
      lineage &&
      !(await this.repo.questionOfSurvey(surveyId, lineage))
    )
      f.questionLineageId = 'notFound';
    if (
      surveyId &&
      v.followUpWaveId &&
      !(await this.repo.waveOfSurvey(surveyId, v.followUpWaveId))
    )
      f.followUpWaveId = 'notFound';
    const takipciler = await this.takipciler(
      user.tenantId,
      b.followerIds ?? [],
      v.unitPath,
      f,
    );
    if (Object.keys(f).length) throw hata.validation(f);

    // Başlangıç puanı (K5–K6): açanın raporda gördüğü hesapla; eşik altı / sayısal değil → boş
    const puan =
      surveyId && lineage
        ? await this.raporlar.questionScore(
            user,
            surveyId,
            waveId,
            lineage,
            v.unitId,
          )
        : null;
    const baseline = puan ? { ...puan, at: new Date().toISOString() } : null;

    const id = await this.repo.transaction(async (trx) => {
      const yeni = await this.repo.insert(trx, {
        tenantId: user.tenantId,
        userId: user.userId,
        title: v.title,
        description: v.description,
        ownerId: v.ownerId,
        unitId: v.unitId,
        surveyId,
        waveId,
        questionLineageId: lineage,
        priority: v.priority,
        dueOn: v.dueOn,
        followUpWaveId: v.followUpWaveId,
        baseline,
      });
      await this.repo.setFollowers(
        trx,
        yeni,
        takipciler.map((t) => t.id),
      );
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'action.create',
        subjectType: 'action',
        subjectId: yeni,
        meta: { title: v.title, owner: v.ownerName },
        ip,
      });
      return yeni;
    });
    if (v.ownerId !== user.userId) {
      this.bildirim.atandi({
        actionId: id,
        ownerId: v.ownerId,
        atayan: user.name,
        baslik: v.title,
        sonTarih: v.dueOn,
      });
    }
    return this.get(user, id);
  }

  async update(
    user: SessionUser,
    id: string,
    b: ActionBodyDto,
    ip: string | null,
  ) {
    const k = await this.kim(user);
    const d = await this.duzenlenebilir(k, id);
    // Tarih değişmediyse eski (geçmiş) son tarih kalabilir
    const v = await this.dogrula(k, b, d.due_on);
    if (
      v.followUpWaveId &&
      (!d.survey_id ||
        !(await this.repo.waveOfSurvey(d.survey_id, v.followUpWaveId)))
    )
      throw hata.validation({ followUpWaveId: 'notFound' });

    // Değişiklik kaydı ekranda okunabilsin diye adlarla (kimlik değil)
    const fark =
      degisiklikler(
        {
          title: d.title,
          owner: d.owner_name,
          unit: d.unit_name,
          priority: d.priority,
          dueOn: d.due_on,
          followUpWave: d.follow_up_wave_id,
        },
        {
          title: v.title,
          owner: v.ownerName,
          unit: v.unitName,
          priority: v.priority,
          dueOn: v.dueOn,
          followUpWave: v.followUpWaveId,
        },
      ) ?? {};
    // Açıklama: yalnız "değişti" bilgisi; metin ikinci kez yazılmaz
    if ((d.description ?? null) !== v.description)
      fark.description = [null, null];
    if (!Object.keys(fark).length) return this.detay(k, d);
    await this.repo.transaction(async (trx) => {
      await this.repo.update(trx, id, v);
      await this.repo.addUpdate(trx, id, user.userId, null, fark);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'action.update',
        subjectType: 'action',
        subjectId: id,
        meta: { title: v.title, fields: Object.keys(fark) },
        ip,
      });
    });
    // Sorumlu değiştiyse yeni sorumluya posta (kendine atamada değil)
    if (v.ownerId !== d.owner_id && v.ownerId !== user.userId) {
      this.bildirim.atandi({
        actionId: id,
        ownerId: v.ownerId,
        atayan: user.name,
        baslik: v.title,
        sonTarih: v.dueOn,
      });
    }
    return this.get(user, id);
  }

  async changeState(
    user: SessionUser,
    id: string,
    b: ActionStateDto,
    ip: string | null,
  ) {
    const k = await this.kim(user);
    const d = await this.repo.detail(user.tenantId, id, user.userId, k.scope);
    if (!d) throw hata.notFound();
    const yonetici = k.manage && this.kapsamda(k.scope, d.unit_path);
    const sorumlu = d.owner_id === user.userId;
    if (!yonetici && !sorumlu) throw hata.forbidden();
    const not = b.note?.trim() || null;
    const sorun = gecisHatasi(d.state, b.state, yonetici ? 'manager' : 'owner');
    if (sorun === 'forbidden') throw hata.forbidden();
    if (sorun) throw hata.validation({ state: sorun });
    if (b.state === 'cancelled' && !not)
      throw hata.validation({ note: 'required' });

    await this.repo.transaction(async (trx) => {
      await this.repo.setState(
        trx,
        id,
        b.state,
        b.state === 'cancelled' ? not : null,
      );
      await this.repo.addUpdate(trx, id, user.userId, not, {
        state: [d.state, b.state],
      });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'action.state',
        subjectType: 'action',
        subjectId: id,
        meta: { title: d.title, from: d.state, to: b.state },
        ip,
      });
    });
    return this.get(user, id);
  }

  async addNote(user: SessionUser, id: string, b: ActionNoteDto) {
    const k = await this.kim(user);
    const d = await this.repo.detail(user.tenantId, id, user.userId, k.scope);
    if (!d) throw hata.notFound();
    const yonetici = k.manage && this.kapsamda(k.scope, d.unit_path);
    if (
      !yonetici &&
      d.owner_id !== user.userId &&
      !(await this.repo.isFollower(id, user.userId))
    )
      throw hata.forbidden();
    const not = b.note.trim();
    if (!not) throw hata.validation({ note: 'required' });
    await this.repo.transaction(async (trx) => {
      await this.repo.addUpdate(trx, id, user.userId, not, null);
      await this.repo.touch(trx, id);
    });
    return this.get(user, id);
  }

  async setFollowers(
    user: SessionUser,
    id: string,
    b: ActionFollowersDto,
    ip: string | null,
  ) {
    const k = await this.kim(user);
    const d = await this.duzenlenebilir(k, id);
    const f: Record<string, string> = {};
    const yeni = await this.takipciler(
      user.tenantId,
      b.userIds,
      d.unit_path,
      f,
    );
    if (Object.keys(f).length) throw hata.validation(f);
    const eski = await this.repo.followers(id);
    const fark = degisiklikler(
      { followers: eski.map((x) => x.name).sort() },
      { followers: yeni.map((x) => x.name).sort() },
    );
    if (!fark) return this.detay(k, d);
    await this.repo.transaction(async (trx) => {
      await this.repo.setFollowers(
        trx,
        id,
        yeni.map((x) => x.id),
      );
      await this.repo.addUpdate(trx, id, user.userId, null, fark);
      await this.repo.touch(trx, id);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'action.update',
        subjectType: 'action',
        subjectId: id,
        meta: { title: d.title, fields: ['followers'] },
        ip,
      });
    });
    return this.get(user, id);
  }

  // --- Yardımcılar ---

  /** Görünür + yönetici + birimi kapsamda; değilse 404 / 403. */
  private async duzenlenebilir(k: Kim, id: string): Promise<AksiyonDetayi> {
    const d = await this.repo.detail(
      k.user.tenantId,
      id,
      k.user.userId,
      k.scope,
    );
    if (!d) throw hata.notFound();
    if (!k.manage || !this.kapsamda(k.scope, d.unit_path))
      throw hata.forbidden();
    if (d.state === 'cancelled') throw hata.validation({ state: 'final' });
    return d;
  }

  /** Ortak alan doğrulaması (oluştur / düzenle). eskiGun: düzenlemede kayıtlı son tarih. */
  private async dogrula(
    k: Kim,
    b: ActionBodyDto,
    eskiGun: string | null = null,
  ) {
    const f: Record<string, string> = {};
    const title = squash(b.title);
    if (!title) f.title = 'required';
    const description = b.description?.trim() || null;
    const dueOn = b.dueOn?.trim() || null;
    if (dueOn && !gecerliGun(dueOn)) f.dueOn = 'format';
    else if (dueOn && dueOn !== eskiGun && dueOn < bugunIstanbul())
      f.dueOn = 'past';
    const followUpWaveId = b.followUpWaveId || null;

    let unitId: string | null = null;
    let unitPath: string | null = null;
    let unitName: string | null = null;
    if (b.unitId) {
      const u = await this.repo.unit(k.user.tenantId, b.unitId);
      if (!u) f.unitId = 'notFound';
      else if (!this.kapsamda(k.scope, u.path)) f.unitId = 'scope';
      else {
        unitId = u.id;
        unitPath = u.path;
        unitName = u.name;
      }
    } else if (!k.scope.allUnits) {
      // Kapsamı sınırlı yönetici birimsiz (şirket geneli) aksiyon açamaz (G4)
      f.unitId = 'required';
    }
    const ownerName = await this.aday(k.user.tenantId, b.ownerId, unitPath);
    if (!ownerName) f.ownerId = 'notAllowed';
    if (Object.keys(f).length) throw hata.validation(f);

    return {
      title,
      description,
      ownerId: b.ownerId,
      ownerName: ownerName!,
      unitId,
      unitPath,
      unitName,
      priority: b.priority,
      dueOn,
      followUpWaveId,
    };
  }

  private async takipciler(
    tenantId: string,
    ids: readonly string[],
    unitPath: string | null,
    f: Record<string, string>,
  ): Promise<{ id: string; name: string }[]> {
    const out: { id: string; name: string }[] = [];
    for (const id of [...new Set(ids)]) {
      const ad = await this.aday(tenantId, id, unitPath);
      if (!ad) {
        f.followerIds = 'notAllowed';
        continue;
      }
      out.push({ id, name: ad });
    }
    return out;
  }

  private satir(r: AksiyonSatiri) {
    return {
      id: r.id,
      title: r.title,
      state: r.state,
      priority: r.priority,
      dueOn: r.due_on,
      overdue: r.overdue,
      owner: { id: r.owner_id, name: r.owner_name },
      unit: r.unit_id ? { id: r.unit_id, name: r.unit_name ?? '' } : null,
      survey: r.survey_id
        ? { id: r.survey_id, title: r.survey_title ?? '' }
        : null,
      updatedAt: r.updated_at.toISOString(),
    };
  }

  /**
   * Sonuç puanı (K7, G6): sabitlenmişse o; değilse takip gönderiminden okuyanın raporda gördüğü
   * hesapla. Takip gönderimi bittiyse ve okuyan birimi tam görüyorsa sabitlenir (sonra veri
   * saklama süresiyle silinse de sonuç kalır).
   */
  private async sonuc(
    k: Kim,
    d: AksiyonDetayi,
  ): Promise<{ outcome: Record<string, unknown> | null; final: boolean }> {
    if (d.outcome) return { outcome: d.outcome, final: true };
    if (!d.follow_up_wave_id || !d.survey_id || !d.question_lineage_id)
      return { outcome: null, final: false };
    const puan = await this.raporlar.questionScore(
      k.user,
      d.survey_id,
      d.follow_up_wave_id,
      d.question_lineage_id,
      d.unit_id,
    );
    if (!puan) return { outcome: null, final: false };
    const outcome = { ...puan, at: new Date().toISOString() };
    if (d.follow_up_done && this.kapsamda(k.scope, d.unit_path)) {
      await this.repo.setOutcome(d.id, outcome);
      return { outcome, final: true };
    }
    return { outcome, final: false };
  }

  /**
   * Başlangıç, ara ve sonuç puanı rapordan gelir; üçü de yalnız raporu görebilene gösterilir (sorumlu da olsa):
   * report.view + rapor erişimi (özel listede, göç 075) + birim kapsamı (anket sahibi ve sınırsız kapsam hepsini görür).
   */
  private async puanGorur(k: Kim, d: AksiyonDetayi): Promise<boolean> {
    if (!k.rapor) return false;
    if (!d.survey_id) return true;
    if (!(await this.repo.raporuGorur(d.survey_id, k.user.userId))) return false;
    if (k.scope.unlimited || this.kapsamda(k.scope, d.unit_path)) return true;
    return this.repo.anketSahibi(d.survey_id, k.user.userId);
  }

  private async detay(k: Kim, d: AksiyonDetayi) {
    const puanGorur = await this.puanGorur(k, d);
    const [takipci, notlar, son] = await Promise.all([
      this.repo.followers(d.id),
      this.repo.updates(d.id),
      puanGorur ? this.sonuc(k, d) : { outcome: null, final: false },
    ]);
    const yonetici = k.manage && this.kapsamda(k.scope, d.unit_path);
    const sorumlu = d.owner_id === k.user.userId;
    const acik = d.state !== 'cancelled';
    return {
      ...this.satir(d),
      description: d.description,
      wave: d.wave_id ? { id: d.wave_id, name: d.wave_name ?? '' } : null,
      questionLineageId: d.question_lineage_id,
      followUpWave: d.follow_up_wave_id
        ? { id: d.follow_up_wave_id, name: d.follow_up_wave_name ?? '' }
        : null,
      baseline: puanGorur ? d.baseline : null,
      outcome: son.outcome,
      /** true: takip gönderimi bitti, sonuç sabit; false: ara sonuç */
      outcomeFinal: son.final,
      cancelReason: d.cancel_reason,
      createdBy: d.created_by_name,
      createdAt: d.created_at.toISOString(),
      doneAt: d.done_at?.toISOString() ?? null,
      followers: takipci,
      updates: notlar.map((n) => ({
        id: n.id,
        author: n.author_name,
        note: n.note,
        changes: n.changes,
        at: n.created_at.toISOString(),
      })),
      can: {
        edit: yonetici && acik,
        changeState: (yonetici || sorumlu) && acik,
        cancel: yonetici && acik,
        comment:
          yonetici || sorumlu || takipci.some((t) => t.id === k.user.userId),
      },
    };
  }
}
