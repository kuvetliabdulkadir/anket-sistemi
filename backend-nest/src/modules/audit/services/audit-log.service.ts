// İşlem günlüğü uçlarının iş kuralları. Sözleşme: frontend/packages/api/src/audit.ts
//
// İki kural:
//   1. Süper admin her kaydı görür; diğer yöneticiler YALNIZ kendi işlemlerini
//      ("Etkinliğim"). Bunu istemcinin mine=1 göndermesine bırakmıyoruz — sunucu
//      zorluyor, yoksa süzgeci kaldıran herkes herkesin işlemini okur.
//   2. IP yalnız süper admine gönderilir (showIp).
//
// Dışa aktarmanın kendisi de günlüğe yazılır (audit.export): kim hangi süzgeçle kaç
// satır aldı sorusunun cevabı aranır.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  AuditLogRepository,
  type LogFilter,
  type LogRow,
} from '../repositories/audit-log.repository.js';
import {
  kategoriOf,
  onekleriOf,
  type AuditCategory,
  type AuditDetail,
  type AuditList,
  type AuditRow,
} from '../audit-log.types.js';
import type { AuditQueryDto } from '../dto/audit-query.dto.js';

/** Bir sayfadaki satır sayısı; ekran da bu değeri kullanıyor. */
const PAGE_SIZE = 50;

/** Sonuç sınırı: üstü "truncated" olarak bildirilir, sorgu veritabanını yormaz. */
const LIMIT = 5000;

const auditErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'AUDIT_NOT_FOUND'),
};

@Injectable()
export class AuditLogService {
  constructor(
    private readonly repo: AuditLogRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: SessionUser, query: AuditQueryDto): Promise<AuditList> {
    const filter = this.suzgec(user, query);
    const sayfa = Math.max(1, query.page ?? 1);

    const [rows, total, users, days] = await Promise.all([
      this.repo.list(user.tenantId, filter, PAGE_SIZE, (sayfa - 1) * PAGE_SIZE),
      this.repo.count(user.tenantId, filter, LIMIT),
      // Kullanıcı süzgeci yalnız adminde görünür; başkasının adını listelemeye gerek yok.
      user.isSuperAdmin ? this.repo.actors(user.tenantId) : Promise.resolve([]),
      this.repo.auditDays(user.tenantId),
    ]);

    const en = new Date();
    if (days !== null) en.setDate(en.getDate() - days);

    return {
      items: rows.map((r) => this.satir(r, user.isSuperAdmin)),
      total,
      pageSize: PAGE_SIZE,
      truncated: total >= LIMIT,
      limit: LIMIT,
      keptSince: days === null ? null : en.toISOString().slice(0, 10),
      showIp: user.isSuperAdmin,
      users,
    };
  }

  async detail(user: SessionUser, id: string): Promise<AuditDetail> {
    const row = await this.repo.byId(user.tenantId, id);
    // Admin olmayan yalnız kendi kaydını açabilir; başkasının kaydı "yok"tur.
    if (!row || (!user.isSuperAdmin && row.actor_id !== user.userId)) {
      throw auditErrors.notFound();
    }

    const meta = this.meta(row);
    return {
      ...this.satir(row, user.isSuperAdmin),
      meta: Object.keys(meta).length > 0 ? meta : undefined,
      diff: this.diff(row),
    };
  }

  /**
   * Süzgece uyan kayıtlar (sınır kadar). İşlemin kendisi günlüğe yazılır; dışa aktarılan
   * satır sayısı ve süzgeç kaydın içinde durur.
   */
  async export(
    user: SessionUser,
    query: AuditQueryDto,
    ip: string | null,
  ): Promise<{ items: AuditDetail[] }> {
    const filter = this.suzgec(user, query);
    const rows = await this.repo.list(user.tenantId, filter, LIMIT, 0);

    const items = rows.map((r) => {
      const meta = this.meta(r);
      return {
        ...this.satir(r, user.isSuperAdmin),
        meta: Object.keys(meta).length > 0 ? meta : undefined,
        diff: this.diff(r),
      };
    });

    await this.yazKendiKaydi(user, query, items.length, ip);

    return { items };
  }

  // --- Yardımcılar ---

  private async yazKendiKaydi(
    user: SessionUser,
    query: AuditQueryDto,
    count: number,
    ip: string | null,
  ): Promise<void> {
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'audit.export',
        subjectType: 'audit',
        subjectId: null,
        meta: {
          count,
          from: query.from ?? null,
          to: query.to ?? null,
          category: query.category ?? null,
          userId: query.userId ?? null,
          result: query.result ?? null,
          mine: user.isSuperAdmin ? (query.mine ?? false) : true,
        },
        ip,
      }),
    );
  }

  /** İstemcinin gönderdiği süzgeç + sunucunun zorladığı sınırlar. */
  private suzgec(user: SessionUser, query: AuditQueryDto): LogFilter {
    const kategori = query.category as AuditCategory | undefined;
    return {
      from: query.from,
      to: query.to,
      userId: query.userId,
      prefixes: kategori ? onekleriOf(kategori) : [],
      q: query.q,
      result: query.result,
      // Admin olmayan her zaman yalnız kendi işlemlerini görür.
      onlyUserId: user.isSuperAdmin
        ? query.mine
          ? user.userId
          : undefined
        : user.userId,
    };
  }

  private satir(r: LogRow, admin: boolean): AuditRow {
    const meta = this.meta(r);
    return {
      id: r.id,
      at: r.at.toISOString(),
      userId: r.actor_id ?? '',
      // Sistem işleri (gece temizliği, zamanlanmış senkron) kullanıcısız yazılır;
      // doldurma olaylarını panel hesabı olmayan katılımcı yapar.
      userName:
        r.user_name ?? (r.action.startsWith('fill.') ? 'Katılımcı' : 'Sistem'),
      category: kategoriOf(r.action),
      action: r.action,
      target: r.subject_type
        ? `${r.subject_type}${r.subject_id ? `#${r.subject_id}` : ''}`
        : '',
      result: meta.result === 'denied' ? 'denied' : 'ok',
      ...(admin ? { ip: r.ip ?? undefined } : {}),
      hasDiff: Object.keys(meta).length > 0,
    };
  }

  /** meta jsonb'si ekrana metin olarak gider: iç içe değerler JSON'a çevrilir. */
  private meta(r: LogRow): Record<string, string> {
    const cikti: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.meta ?? {})) {
      if (v === null || v === undefined) continue;
      cikti[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    return cikti;
  }

  /**
   * Önce/sonra listesi. Şu an yalnız kişi güncellemesi alan adlarını yazıyor
   * (meta.fields = "first_name,unit"); gerçek önce/sonra değerleri people.person_history
   * tablosunda duruyor. Ayar ve yetki değişiklikleri Faz 1 kapanışında eklenecek.
   */
  private diff(r: LogRow): AuditDetail['diff'] {
    const alanlar = (r.meta?.fields as string | undefined)
      ?.split(',')
      .filter(Boolean);
    if (!alanlar || alanlar.length === 0) return undefined;
    return alanlar.map((field) => ({ field, before: '', after: '' }));
  }
}
