// Kişi rolü sözleşmesi. Panel karşılığı (Ayarlar → Roller) planın 9. adımında yazılacak.

export interface PersonRole {
  id: string;
  /** Kalıcı kod; davet ve cevap anlık görüntülerinde bu saklanır, değiştirilemez. */
  code: string;
  name: string;
  /** Sistem rolü: kod ve varlığı kurumun elinde değil (çalışan/müşteri/paydaş). */
  isSystem: boolean;
  sort: number;
  status: 'active' | 'passive';
  /** Bu rolü taşıyan aktif kişi sayısı. */
  personCount: number;
}
