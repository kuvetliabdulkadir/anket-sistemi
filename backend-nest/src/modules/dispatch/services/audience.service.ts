// Kitle uçlarının iş kuralları (Faz 3 / Adım 3.4). Sözleşme: dispatchWizard.ts (scope, people, preview).
//
// Kapsam (K2): yönetici yalnız kendi kapsamındaki birim ve kişileri görür ve seçebilir.
// Gruplar kurumun hepsi listelenir ama üye sayısı yalnız kapsamdakilerdir (Gruplar ekranıyla aynı).
// resolve() gönderim oluştururken (3.5) de kullanılır: önizlemede görülen kitle ile davet açılan
// kitle aynı hesaptan çıkar.
import { Injectable } from '@nestjs/common';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import type { Scope } from '../../auth/lib/scope.js';
import { rulesOf } from '../../groups/lib/group-rules.js';
import { GroupsRepository } from '../../groups/repositories/groups.repository.js';
import { PeopleRepository } from '../../people/repositories/people.repository.js';
import type {
  AudiencePerson,
  AudiencePreview,
  AudienceScope,
  AudienceSpec,
} from '../dispatch.types.js';
import { birlestir, onizleme, type KitleSonucu } from '../lib/audience.js';
import {
  AudienceRepository,
  type DavetKisisi,
} from '../repositories/audience.repository.js';

/** Kişi aramasında en çok satır (sözleşme: 50). */
const ARAMA_SINIRI = 50;

@Injectable()
export class AudienceService {
  constructor(
    private readonly repo: AudienceRepository,
    private readonly groups: GroupsRepository,
    private readonly people: PeopleRepository,
    private readonly perms: PermissionsService,
  ) {}

  private async kapsam(user: SessionUser): Promise<Scope> {
    return (await this.perms.forUser(user.userId, user.isSuperAdmin)).scope;
  }

  async scope(user: SessionUser): Promise<AudienceScope> {
    const kapsam = await this.kapsam(user);
    const [birimler, gruplar, sayilar] = await Promise.all([
      this.repo.scopeUnits(user.tenantId, kapsam),
      this.repo.activeGroups(user.tenantId),
      this.repo.counts(user.tenantId, kapsam),
    ]);

    // Üst birimi kapsam dışındaysa ağaçta kök olarak görünür.
    const gorunen = new Set(birimler.map((b) => b.id));
    const units = birimler.map(({ rawParent, ...b }) => ({
      ...b,
      parentId: rawParent && gorunen.has(rawParent) ? rawParent : null,
    }));

    const statik = await this.groups.staticCounts(
      user.tenantId,
      gruplar.filter((g) => !g.is_dynamic).map((g) => g.id),
      kapsam,
    );
    const groups = await Promise.all(
      gruplar.map(async (g) => ({
        id: g.id,
        name: g.name,
        kind: g.is_dynamic ? ('dynamic' as const) : ('static' as const),
        members: g.is_dynamic
          ? (await this.groups.ruleCount(user.tenantId, rulesOf(g), kapsam))
              .inScope
          : (statik.get(g.id)?.inScope ?? 0),
      })),
    );
    return { units, groups, total: sayilar.total, byType: sayilar.byType };
  }

  async searchPeople(
    user: SessionUser,
    q: string,
    type?: string,
    page = 1,
  ): Promise<{ items: AudiencePerson[]; total: number }> {
    const kapsam = await this.kapsam(user);
    const filtre = {
      q: q.trim() || undefined,
      roles: type ? [type] : undefined,
      status: 'active' as const,
    };
    const [satirlar, total] = await Promise.all([
      this.people.list(user.tenantId, kapsam, filtre, {
        limit: ARAMA_SINIRI,
        offset: (page - 1) * ARAMA_SINIRI,
      }),
      this.people.count(user.tenantId, kapsam, filtre),
    ]);
    return {
      items: satirlar.map((p) => ({
        id: p.id,
        name: `${p.first_name} ${p.last_name}`,
        type: p.type,
        unit: p.unit_name,
        hasPhone: p.phone_last4 !== null,
      })),
      total,
    };
  }

  /** Kitle tanımını tekil kişi listesine çevirir (kapsam, aktiflik, rol süzgeci, hariçler). */
  async resolve(
    tenantId: string,
    kapsam: Scope,
    spec: AudienceSpec,
  ): Promise<{ sonuc: KitleSonucu; kisiler: DavetKisisi[] }> {
    const [satirlar, haric] = await Promise.all([
      this.repo.sources(tenantId, kapsam, spec),
      this.repo.excluded(tenantId, spec),
    ]);
    const sonuc = birlestir(satirlar, haric);
    return { sonuc, kisiler: await this.repo.people(tenantId, sonuc.ids) };
  }

  async preview(
    user: SessionUser,
    spec: AudienceSpec,
    kanallar: readonly string[] = ['sms'],
  ): Promise<AudiencePreview> {
    const { sonuc, kisiler } = await this.resolve(
      user.tenantId,
      await this.kapsam(user),
      spec,
    );
    return onizleme(sonuc, kisiler, kanallar);
  }

  /** Gönderim oluştururken kapsamı tekrar almamak için. */
  scopeOf(user: SessionUser): Promise<Scope> {
    return this.kapsam(user);
  }
}
