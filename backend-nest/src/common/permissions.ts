// Panel izin kodları. Kaynak: frontend/packages/api/src/panel.ts → Permission tipi.
// Liste kodda sabit durur; Adım 7'de bir tohumlayıcı bunları iam.permissions tablosuna yazar
// ve GET /api/permissions/catalog bu listeyi döndürür.
//
// Adım 6'da yalnız süper admine "hepsi" vermek için kullanılıyor; rol/izin okuma Adım 7'de gelir.

export const PERMISSIONS = [
  'survey.create',
  'template.save',
  'survey.import',
  'dispatch.send',
  'automation.manage',
  'channel.sms',
  'channel.portal',
  'channel.whatsapp',
  'dispatch.named',
  'customer.followup',
  'report.view',
  'report.export',
  'report.rawComments',
  'people.manage',
  'people.import',
  'people.revealPhone',
  'groups.manage',
  'units.manage',
  'messageTemplates.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
