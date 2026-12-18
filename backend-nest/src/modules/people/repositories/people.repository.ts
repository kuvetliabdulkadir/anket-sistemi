// Kişi modülünün SQL'i. Kural (units.repository ile aynı): repository SQL bilir, HTTP bilmez.
//
// Kapsam: kişi, bağlı olduğu birimin yolu (org.units.path) üzerinden süzülür. Yönetici
// kapsamı dışındaki kişi hiç görünmez — "var ama göremiyorsun" demek bile bilgi sızdırır.
//
// Telefon üç kolonda duruyor: phone_enc (şifreli tam numara), phone_bidx (aranabilir kör
// indeks), phone_last4 (maskeli gösterim). Liste phone_last4 ile çizilir, yani satırları
// göstermek için hiçbir numara ÇÖZÜLMEZ.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { fold, likeKacir, normRef, KATLA_FROM, KATLA_TO } from '../../../common/text/text.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import type { DB } from '../../../db/types.generated.js';
import type { Scope } from '../../auth/lib/scope.js';
import { kisiKapsamSql } from '../../auth/lib/scope-sql.js';
import type { PersonSource, PersonType } from '../people.types.js';

/** Liste ve detay sorgularının ortak satırı. */
export interface PersonRow {
  id: string;
  first_name: string;
  last_name: string;
  type: PersonType;
  roles: string[];
  unit_id: string;
  unit_name: string;
  phone_last4: string | null;
  external_ref: string | null;
  sms_ok: boolean;
  wa_ok: boolean;
  email_ok: boolean;
  source: PersonSource;
  status: 'active' | 'passive';
  updated_at: Date;
}

/**
 * Detayda ek olarak şifreli e-posta ve telefonun kör indeksi gelir. Kör indeks,
 * "telefon değişti mi" sorusunu numarayı ÇÖZMEDEN yanıtlamak için var: yeni numaranın
 * indeksi eskisiyle aynıysa değişmemiştir.
 */
export interface PersonDetailRow extends PersonRow {
  email_enc: Buffer | null;
  phone_bidx: Buffer | null;
  email_bidx: Buffer | null;
}

/** Numaraya / adrese konmuş gönderim engeli (dist.suppressions). */
export interface BlockRow {
  channel: 'sms' | 'whatsapp' | 'email';
  reason: string;
  created_at: Date;
  expires_at: Date | null;
}

/**
 * Çakışma bildirimi için yeterli satır. Kapsam kararı servise ait olduğu için birimin
 * yolu da gelir (kapsam dışı kayıtta ad/birim gizlenir).
 */
export interface PersonRefRow {
  id: string;
  first_name: string;
  last_name: string;
  unit_name: string;
  unit_path: string;
  phone_last4: string | null;
  source: PersonSource;
  status: 'active' | 'passive';
  /** rol kodları (kapsamın kişi türü boyutu için) */
  roles: string[];
}

/** Geçmiş satırının ham hâli; alan kodu ve değerleri servis katmanında Türkçeye çevrilir. */
export interface HistoryRowDb {
  changed_at: Date;
  by_name: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
}

/** Telefonun üç kolonu bir arada: ya üçü birlikte yazılır ya hiçbiri. */
export interface PhoneWrite {
  enc: Buffer;
  bidx: Buffer;
  last4: string;
}

/** E-posta: şifreli değer + kör indeks (053) birlikte yazılır; null = temizlenir. */
export interface EmailWrite {
  enc: Buffer;
  bidx: Buffer;
}

/** email: undefined → kolonlara dokunulmaz; null → temizlenir. */
const epostaKolonlari = (e: EmailWrite | null | undefined) =>
  e === undefined ? {} : { email_enc: e?.enc ?? null, email_bidx: e?.bidx ?? null };

/** Kişi kaydının yazılabilir alanları (ekleme ve düzenleme aynı kümeyi kullanır). */
export interface PersonWrite {
  firstName: string;
  lastName: string;
  unitId: string;
  /** undefined = e-posta kolonlarına DOKUNULMAZ; null = temizlenir. */
  email?: EmailWrite | null;
  externalRef: string | null;
  smsOk: boolean;
  waOk: boolean;
  /** undefined = DOKUNULMAZ (eklemede varsayılan açık, düzenlemede korunur) */
  emailOk?: boolean;
  /** undefined = telefon kolonlarına DOKUNULMAZ (düzenlemede alan boş bırakıldı). */
  phone?: PhoneWrite;
}

/** Liste süzgeçleri. Karşılığı frontend'deki PeopleQuery (portal süzgeci kaldırıldı). */
export interface PeopleFilter {
  /** Ad, sicil/cari kod ya da telefonun son 4 hanesi. */
  q?: string;
  type?: PersonType;
  /** Rol kodları; kişi BİRİNİ taşıyorsa listeye girer. */
  roles?: string[];
  /** Bu birim ve ALTINDAKİ birimler. */
  unitId?: string;
  source?: PersonSource;
  status: 'active' | 'inactive' | 'all';
  phone?: 'yes' | 'no';
}


/** Ortak select listesi (liste ve detay aynı alanları döndürsün diye tek yerde). */
const PERSON_SELECT = sql`
  p.id::text AS id, p.first_name, p.last_name, people.primary_role(p.id) AS type,
  (SELECT coalesce(array_agg(r.code ORDER BY r.sort, r.code), '{}')
     FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
    WHERE pr.person_id = p.id) AS roles,
  p.unit_id::text AS unit_id, cu.name AS unit_name,
  p.phone_last4, p.external_ref, p.sms_ok, p.wa_ok, p.email_ok, p.source, p.status, p.updated_at
`;

@Injectable()
export class PeopleRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  transaction<T>(is: (trx: Kysely<DB>) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => is(trx));
  }

  /**
   * Süzgece uyan kişiler. limit verilmezse tamamı döner (dışa aktarma); verilirse sayfa.
   * Sıralama katlanmış ada göre: veritabanı collation'ına bağlı kalmadan Türkçe sıraya yakın
   * ve karşılaştırmayla tutarlı sonuç verir.
   */
  async list(
    tenantId: string,
    scope: Scope,
    filter: PeopleFilter,
    sayfa?: { limit: number; offset: number },
  ): Promise<PersonRow[]> {
    const kosul = this.whereFragment(tenantId, scope, filter);
    const sinir = sayfa
      ? sql`LIMIT ${sayfa.limit} OFFSET ${sayfa.offset}`
      : sql``;

    const { rows } = await sql<PersonRow>`
      SELECT ${PERSON_SELECT}
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE ${kosul}
       ORDER BY translate(lower(p.first_name), ${KATLA_FROM}, ${KATLA_TO}),
                translate(lower(p.last_name), ${KATLA_FROM}, ${KATLA_TO}),
                p.id
       ${sinir}
    `.execute(this.db);

    return rows;
  }

  /** Süzgece uyan toplam satır (sayfalama için). */
  async count(
    tenantId: string,
    scope: Scope,
    filter: PeopleFilter,
  ): Promise<number> {
    const kosul = this.whereFragment(tenantId, scope, filter);
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE ${kosul}
    `.execute(this.db);
    return rows[0]?.n ?? 0;
  }

  /** Tek kişi; kapsam dışındaysa null (çağıran "bulunamadı" der). */
  async findById(
    tenantId: string,
    id: string,
    scope: Scope,
  ): Promise<PersonDetailRow | null> {
    const kapsam = this.scopeFragment(scope);
    const { rows } = await sql<PersonDetailRow>`
      SELECT ${PERSON_SELECT}, p.email_enc, p.phone_bidx, p.email_bidx
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint AND p.id = ${id}::bigint AND ${kapsam}
    `.execute(this.db);

    return rows[0] ?? null;
  }

  /** Kişinin numarasına / adresine konmuş, süresi dolmamış gönderim engelleri. */
  async channelBlocks(
    tenantId: string,
    phoneBidx: Buffer | null,
    emailBidx: Buffer | null,
  ): Promise<BlockRow[]> {
    if (!phoneBidx && !emailBidx) return [];
    const { rows } = await sql<BlockRow>`
      SELECT channel::text AS channel, reason, created_at, expires_at
        FROM dist.suppressions
       WHERE tenant_id = ${tenantId}::bigint
         AND (expires_at IS NULL OR expires_at > now())
         AND ((channel IN ('sms', 'whatsapp') AND to_bidx = ${phoneBidx})
           OR (channel = 'email' AND to_bidx = ${emailBidx}))
       ORDER BY array_position(ARRAY['sms', 'whatsapp', 'email'], channel::text)
    `.execute(this.db);
    return rows;
  }

  /** Engeli kaldırır; kaldırılanın sebebini döner (engel yoksa null). */
  async removeBlock(
    trx: Kysely<DB>,
    tenantId: string,
    channel: BlockRow['channel'],
    bidx: Buffer,
  ): Promise<string | null> {
    const { rows } = await sql<{ reason: string }>`
      DELETE FROM dist.suppressions
       WHERE tenant_id = ${tenantId}::bigint AND channel = ${channel}::dist.channel
         AND to_bidx = ${bidx}
      RETURNING reason
    `.execute(trx);
    return rows[0]?.reason ?? null;
  }

  /**
   * Toplu işlem için birden çok kişi. Kapsam süzgeci burada da geçerli: kapsam dışı
   * kimlik gönderilirse satır hiç dönmez, çağıran onu "atlandı" sayar.
   */
  async findManyByIds(
    tenantId: string,
    ids: readonly string[],
    scope: Scope,
  ): Promise<PersonRow[]> {
    if (ids.length === 0) return [];
    // Sayı olmayan kimlik ::bigint dönüşümünü patlatır; süzülerek atılır.
    const sayilar = ids.filter((x) => /^\d+$/.test(x));
    if (sayilar.length === 0) return [];

    const kapsam = this.scopeFragment(scope);
    const { rows } = await sql<PersonRow>`
      SELECT ${PERSON_SELECT}
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.id = ANY(${sayilar}::bigint[])
         AND ${kapsam}
    `.execute(this.db);

    return rows;
  }

  /** Aktif/pasif. deactivated_at şemadaki CHECK gereği durumla birlikte yazılır. */
  async setStatus(trx: Kysely<DB>, id: string, aktif: boolean): Promise<void> {
    await trx
      .updateTable('people.persons')
      .set({
        status: aktif ? 'active' : 'passive',
        deactivated_at: aktif ? null : new Date(),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .execute();
  }

  /** Birim geçmişindeki açık satırı kapatır (kişi pasife alınınca birimde sayılmaz). */
  async closeAssignment(trx: Kysely<DB>, personId: string, an: Date): Promise<void> {
    await trx
      .updateTable('people.unit_assignments')
      .set({ valid_to: an })
      .where('person_id', '=', personId)
      .where('valid_to', 'is', null)
      .execute();
  }

  /** Kişi geçmişi, yenisi üstte. `by` = değişikliği yapan kullanıcının adı. */
  async historyOf(personId: string): Promise<HistoryRowDb[]> {
    const { rows } = await sql<HistoryRowDb>`
      SELECT h.changed_at, u.name AS by_name, h.field, h.old_value, h.new_value, h.reason
        FROM people.person_history h
        LEFT JOIN iam.users u ON u.id = h.changed_by
       WHERE h.person_id = ${personId}::bigint
       ORDER BY h.changed_at DESC, h.id DESC
    `.execute(this.db);
    return rows;
  }

  /**
   * Şifreli telefon. Ayrı bir sorgu: çekmece ve liste satırları şifreli numarayı hiç
   * taşımasın, yalnız "telefonu göster" ucu okusun. Kapsam dışıysa null.
   */
  async phoneEncOf(
    tenantId: string,
    id: string,
    scope: Scope,
  ): Promise<Buffer | null> {
    const kapsam = this.scopeFragment(scope);
    const { rows } = await sql<{ phone_enc: Buffer | null }>`
      SELECT p.phone_enc
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint AND p.id = ${id}::bigint AND ${kapsam}
    `.execute(this.db);

    return rows[0]?.phone_enc ?? null;
  }

  /** Kişinin üye olduğu statik gruplar (dinamik gruplar kuralla hesaplanır, üyelik tutmaz). */
  async groupIds(personId: string): Promise<string[]> {
    const satirlar = await this.db
      .selectFrom('people.group_members')
      .select('group_id')
      .where('person_id', '=', personId)
      .execute();
    return satirlar.map((r) => String(r.group_id));
  }

  // --- Tekrar kontrolü (7.6.4) ---
  //
  // Bu üç sorgu KAPSAM SÜZGECİ KULLANMAZ: tekillik kurum genelindedir. Kapsam dışı bir
  // kayıtla çakışıldığında kullanıcıya "çakışma var" denir ama kimin kaydı olduğu
  // söylenmez (gizleme people.service içinde, PersonRef kurulurken yapılır).

  /** Numarası bu kör indekse eşit olan kayıtlar (aktif + pasif; çağıran ayırır). */
  async findByPhoneIndex(
    tenantId: string,
    bidx: Buffer,
    exceptId?: string,
  ): Promise<PersonRefRow[]> {
    return this.refQuery(
      tenantId,
      sql`p.phone_bidx = ${bidx}`,
      exceptId,
    );
  }

  /**
   * Sicil/cari kodu aynı olan kayıtlar. Karşılaştırma TAM eşitlik: kolona her zaman
   * normalleştirilmiş hâli (normRef: boşluksuz, büyük harf) yazılıyor. SQL'de upper()
   * kullanılmıyor — Postgres'in upper'ı Türkçe i/İ çiftinde normRef ile aynı sonucu
   * vermez, iki taraf ayrışırdı. Şemadaki UNIQUE (tenant_id, external_ref) de bu
   * kolonun ham hâline bakıyor, yani kural tek yerde.
   */
  async findByExternalRef(
    tenantId: string,
    ref: string,
    exceptId?: string,
  ): Promise<PersonRefRow[]> {
    return this.refQuery(tenantId, sql`p.external_ref = ${ref}`, exceptId);
  }

  /**
   * Olası tekrar: AYNI birimde, adı aynı olan aktif kişiler. Yalnız kapsam içindekiler —
   * "aynı adlı biri var" uyarısı, görmeye yetkin olmadığın bir kişi için verilmez
   * (kesin çakışma değil, uyarı; bilgi sızdırmaya değmez).
   */
  async findSimilar(
    tenantId: string,
    scope: Scope,
    unitId: string,
    katlanmisAd: string,
    exceptId?: string,
  ): Promise<PersonRefRow[]> {
    return this.refQuery(
      tenantId,
      sql`p.status = 'active'
          AND p.unit_id = ${unitId}::bigint
          AND ${this.scopeFragment(scope)}
          AND translate(lower(p.first_name || ' ' || p.last_name), ${KATLA_FROM}, ${KATLA_TO}) = ${katlanmisAd}`,
      exceptId,
    );
  }

  /** Üç tekrar sorgusunun ortak gövdesi. */
  private refQuery(
    tenantId: string,
    kosul: ReturnType<typeof sql>,
    exceptId?: string,
  ): Promise<PersonRefRow[]> {
    const haric = exceptId ? sql`AND p.id <> ${exceptId}::bigint` : sql``;
    return sql<PersonRefRow>`
      SELECT p.id::text AS id, p.first_name, p.last_name,
             cu.name AS unit_name, cu.path::text AS unit_path,
             p.phone_last4, p.source, p.status,
             coalesce(ARRAY(SELECT ro.code FROM people.person_roles pr JOIN people.roles ro ON ro.id = pr.role_id
                             WHERE pr.person_id = p.id), '{}') AS roles
        FROM people.persons p
        JOIN org.units cu ON cu.id = p.unit_id
       WHERE p.tenant_id = ${tenantId}::bigint AND ${kosul} ${haric}
       ORDER BY p.id
       LIMIT 20
    `
      .execute(this.db)
      .then((r) => r.rows);
  }

  // --- Yazma ---

  /**
   * Verilen kişilerden, numarası BAŞKA bir aktif kişide duranların kimlikleri.
   * Toplu aktifleştirmede gerekiyor: şemadaki numara tekilliği yalnız aktifleri kapsıyor,
   * yani kişi pasifken numarası başkasına verilmiş olabilir. Kişi başına sorgu atmamak
   * için tek seferde sorulur.
   */
  async phoneTakenBy(tenantId: string, ids: readonly string[]): Promise<Set<string>> {
    const sayilar = ids.filter((x) => /^\d+$/.test(x));
    if (sayilar.length === 0) return new Set();

    const { rows } = await sql<{ id: string }>`
      SELECT p.id::text AS id
        FROM people.persons p
        JOIN people.persons o
          ON o.tenant_id = p.tenant_id AND o.phone_bidx = p.phone_bidx
         AND o.id <> p.id AND o.status = 'active'
       WHERE p.tenant_id = ${tenantId}::bigint
         AND p.phone_bidx IS NOT NULL
         AND p.id = ANY(${sayilar}::bigint[])
    `.execute(this.db);

    return new Set(rows.map((r) => r.id));
  }

  /** Kontrol ile yazma arasına başka istek girmesin diye kaydı kilitler. */
  async lockPerson(trx: Kysely<DB>, id: string): Promise<void> {
    await sql`SELECT 1 FROM people.persons WHERE id = ${id}::bigint FOR UPDATE`.execute(trx);
  }

  /**
   * Çok kişiyi tek seferde, ID sırasıyla kilitler. Toplu işler (Excel aktarımı) bunu başta
   * çağırır: gönderim de alıcıları ID sırasıyla kilitlediği için iki işlem birbirini
   * çapraz beklemez (kilitlenme/deadlock olmaz).
   *
   * `keyShare`: yalnız kişiye bağlı satır yazılacaksa (gruba ekleme). Yabancı anahtarın zaten
   * alacağı en hafif kilit; gönderimin FOR SHARE'ini bekletmez, yalnız sırayı baştan sabitler.
   */
  async lockPeople(
    trx: Kysely<DB>,
    ids: readonly string[],
    mod: 'update' | 'keyShare' = 'update',
  ): Promise<void> {
    if (ids.length === 0) return;
    const kilit = mod === 'keyShare' ? sql`FOR KEY SHARE` : sql`FOR UPDATE`;
    await sql`
      SELECT 1 FROM people.persons WHERE id = ANY(${[...ids]}::bigint[]) ORDER BY id ${kilit}
    `.execute(trx);
  }

  async insertPerson(
    trx: Kysely<DB>,
    tenantId: string,
    veri: PersonWrite & { phone: PhoneWrite },
    source: PersonSource,
  ): Promise<string> {
    const eklenen = await trx
      .insertInto('people.persons')
      .values({
        tenant_id: tenantId,
        first_name: veri.firstName,
        last_name: veri.lastName,
        unit_id: veri.unitId,
        phone_enc: veri.phone.enc,
        phone_bidx: veri.phone.bidx,
        phone_last4: veri.phone.last4,
        ...epostaKolonlari(veri.email ?? null),
        external_ref: veri.externalRef,
        sms_ok: veri.smsOk,
        wa_ok: veri.waOk,
        ...(veri.emailOk === undefined ? {} : { email_ok: veri.emailOk }),
        source,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    return String(eklenen.id);
  }

  /** updated_at elle yazılır: "sürüm" damgası bu kolon (tetikleyici yok). */
  async updatePerson(trx: Kysely<DB>, id: string, veri: PersonWrite): Promise<void> {
    await trx
      .updateTable('people.persons')
      .set({
        first_name: veri.firstName,
        last_name: veri.lastName,
        unit_id: veri.unitId,
        ...epostaKolonlari(veri.email),
        external_ref: veri.externalRef,
        sms_ok: veri.smsOk,
        wa_ok: veri.waOk,
        ...(veri.emailOk === undefined ? {} : { email_ok: veri.emailOk }),
        updated_at: new Date(),
        // Telefon verilmediyse kolonlar olduğu gibi kalır: şifreli numarayı okumadan
        // "aynısını geri yazmak" mümkün değil, o yüzden hiç dokunulmaz.
        ...(veri.phone
          ? {
              phone_enc: veri.phone.enc,
              phone_bidx: veri.phone.bidx,
              phone_last4: veri.phone.last4,
            }
          : {}),
      })
      .where('id', '=', id)
      .execute();
  }

  /** Toplu birim değişikliği: yalnız birim kolonu. */
  async setUnit(trx: Kysely<DB>, id: string, unitId: string): Promise<void> {
    await trx
      .updateTable('people.persons')
      .set({ unit_id: unitId, updated_at: new Date() })
      .where('id', '=', id)
      .execute();
  }

  /** Gruba ekler; zaten üyeyse hiçbir şey yapmaz. Dönüş: gerçekten eklendi mi. */
  async addToGroup(
    trx: Kysely<DB>,
    groupId: string,
    personId: string,
  ): Promise<boolean> {
    const sonuc = await trx
      .insertInto('people.group_members')
      .values({ group_id: groupId, person_id: personId })
      .onConflict((oc) => oc.columns(['group_id', 'person_id']).doNothing())
      .executeTakeFirst();

    return (sonuc?.numInsertedOrUpdatedRows ?? 0n) > 0n;
  }

  /**
   * Kilitli kayıt (source = 'integration'): yalnız iletişim izinleri ve e-posta.
   * Kimlik alanları (ad, telefon, sicil, birim, tür) entegrasyonun elinde kalır.
   */
  async updateContact(
    trx: Kysely<DB>,
    id: string,
    veri: { email: EmailWrite | null; smsOk: boolean; waOk: boolean; emailOk?: boolean },
  ): Promise<void> {
    await trx
      .updateTable('people.persons')
      .set({
        ...epostaKolonlari(veri.email),
        sms_ok: veri.smsOk,
        wa_ok: veri.waOk,
        ...(veri.emailOk === undefined ? {} : { email_ok: veri.emailOk }),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .execute();
  }

  /**
   * Kişi geçmişine satır. `field` İNGİLİZCE kod (first_name, phone, unit…); Türkçe
   * karşılığı geçmiş ucunda üretilir. Telefon değerleri MASKELİ yazılır — geçmiş,
   * numarayı izin kontrolünden kaçırmanın yolu olmasın.
   */
  async appendHistory(
    trx: Kysely<DB>,
    veri: {
      personId: string;
      field: string;
      oldValue: string | null;
      newValue: string | null;
      reason: string | null;
      changedBy: string;
    },
  ): Promise<void> {
    await trx
      .insertInto('people.person_history')
      .values({
        person_id: veri.personId,
        field: veri.field,
        old_value: veri.oldValue,
        new_value: veri.newValue,
        reason: veri.reason,
        changed_by: veri.changedBy,
      })
      .execute();
  }

  /**
   * Birim geçmişi (people.unit_assignments): açık satır kapatılır, yenisi açılır.
   * Katılım raporları "o anda hangi birimdeydi" sorusunu buradan yanıtlayacak.
   */
  async moveAssignment(
    trx: Kysely<DB>,
    personId: string,
    unitId: string,
    an: Date,
  ): Promise<void> {
    await trx
      .updateTable('people.unit_assignments')
      .set({ valid_to: an })
      .where('person_id', '=', personId)
      .where('valid_to', 'is', null)
      .execute();

    await trx
      .insertInto('people.unit_assignments')
      .values({ person_id: personId, unit_id: unitId, valid_from: an })
      .execute();
  }

  /** Verilen kimliklerden kurumun STATİK ve aktif gruplarına ait olanlar. */
  async staticGroupIds(tenantId: string, ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const satirlar = await this.db
      .selectFrom('people.groups')
      .select('id')
      .where('tenant_id', '=', tenantId)
      .where('is_dynamic', '=', false)
      .where('status', '=', 'active')
      .where('id', 'in', ids)
      .execute();
    return satirlar.map((r) => String(r.id));
  }

  /** Statik grup üyeliklerini istenen kümeye getirir (dinamik gruplar üyelik tutmaz). */
  async setGroups(
    trx: Kysely<DB>,
    personId: string,
    istenen: readonly string[],
    mevcut: readonly string[],
  ): Promise<void> {
    const silinecek = mevcut.filter((g) => !istenen.includes(g));
    const eklenecek = istenen.filter((g) => !mevcut.includes(g));

    if (silinecek.length > 0) {
      await trx
        .deleteFrom('people.group_members')
        .where('person_id', '=', personId)
        .where('group_id', 'in', silinecek)
        .execute();
    }
    if (eklenecek.length > 0) {
      await trx
        .insertInto('people.group_members')
        .values(eklenecek.map((g) => ({ group_id: g, person_id: personId })))
        .execute();
    }
  }

  /** Liste ve sayım aynı koşulu kullansın diye tek yerde kurulur. */
  private whereFragment(tenantId: string, scope: Scope, f: PeopleFilter) {
    const parcalar = [
      sql`p.tenant_id = ${tenantId}::bigint`,
      this.scopeFragment(scope),
      // Saklama süresi dolup kimliksizleştirilen kişi listede yok (raporlarda "Silinmiş kişi #id" kalır)
      sql`p.purged_at IS NULL`,
    ];

    if (f.status !== 'all') {
      parcalar.push(sql`p.status = ${f.status === 'active' ? 'active' : 'passive'}`);
    }
    // Tür süzgeci: kişinin rollerinden biri bu kod (kolon değil; kolon düşecek)
    if (f.type) {
      parcalar.push(sql`EXISTS (SELECT 1 FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id WHERE pr.person_id = p.id AND r.code = ${f.type})`);
    }
    // Rol süzgeci VEYA'lı: "müşteri ya da paydaş olanlar". Tür süzgeciyle birlikte
    // gelirse ikisi birden aranır (VE), çünkü ikisi ayrı sorudur.
    if (f.roles && f.roles.length > 0) {
      parcalar.push(sql`EXISTS (
        SELECT 1 FROM people.person_roles pr
          JOIN people.roles r ON r.id = pr.role_id
         WHERE pr.person_id = p.id AND r.code = ANY(${f.roles}::text[])
      )`);
    }
    if (f.source) parcalar.push(sql`p.source = ${f.source}`);
    if (f.phone) {
      parcalar.push(
        f.phone === 'yes' ? sql`p.phone_bidx IS NOT NULL` : sql`p.phone_bidx IS NULL`,
      );
    }
    // Birim süzgeci alt birimleri de kapsar; birim kapsam dışıysa sonuç boş kalır.
    if (f.unitId) {
      parcalar.push(sql`cu.path <@ (
        SELECT su.path FROM org.units su
         WHERE su.id = ${f.unitId}::bigint AND su.tenant_id = ${tenantId}::bigint
      )`);
    }
    if (f.q) parcalar.push(this.searchFragment(f.q));

    return sql`(${sql.join(parcalar, sql` AND `)})`;
  }

  /**
   * Arama: ad/soyad (Türkçe harf duyarsız, parça eşleşme), sicil/cari kod ya da telefonun
   * son 4 hanesi. Telefon TAM numarayla aranamaz; şifreli saklandığı için yalnız kör indeks
   * üzerinden tekrar kontrolünde kullanılır.
   */
  private searchFragment(ham: string) {
    const adTerim = `%${likeKacir(fold(ham))}%`;
    const kodTerim = `%${likeKacir(normRef(ham))}%`;

    const parcalar = [
      sql`translate(lower(p.first_name || ' ' || p.last_name), ${KATLA_FROM}, ${KATLA_TO}) LIKE ${adTerim}`,
      sql`upper(coalesce(p.external_ref, '')) LIKE ${kodTerim}`,
    ];
    if (/^\d{4}$/.test(ham)) parcalar.push(sql`p.phone_last4 = ${ham}`);

    return sql`(${sql.join(parcalar, sql` OR `)})`;
  }

  /**
   * Kapsam koşulu; kişinin birimi üzerinden kurulur. Atama yoksa hiçbir kişi görünmez
   * (FALSE) — units.repository'deki kuralın aynısı.
   */
  private scopeFragment(scope: Scope) {
    // Kural tek yerde: auth/scope-sql.ts (güvenlik; kopyası tutulmaz). Birim + kişi türü.
    return kisiKapsamSql(scope);
  }
}
