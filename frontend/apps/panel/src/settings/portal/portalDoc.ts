// Portal ekibine verilecek HMAC giriş dokümanı (tanıtım: indirilebilir Markdown). Gizli anahtar İÇERMEZ.
// Gerçek sürümde backend dokümanından üretilir; alan adları backend tasarımındaki portal girişiyle aynıdır.
export function portalDoc(): string {
  return `# Anket Sistemi — Portal ile giriş (HMAC)

Panel portalın içine iframe ile gömülür. Portal, oturumdaki kullanıcıyı imzalı bir istekle iletir; ek giriş ekranı yoktur.

## İstek

\`GET https://anket.ozbag.com/portal/giris?sub=<portal_kimligi>&ts=<unix_saniye>&nonce=<rastgele>&sig=<imza>\`

| Alan | Açıklama |
| --- | --- |
| sub | Portaldaki kullanıcı kimliği (ör. P-0107) |
| ts | İsteğin oluşturulduğu an (Unix saniye). 60 saniyeden eskiyse reddedilir. |
| nonce | Her istekte yeni, en az 16 karakter rastgele değer. Aynı nonce ikinci kez kabul edilmez. |
| name, title, unit | İsteğe bağlı: ad, unvan, birim (ilk girişte "Onay bekleyenler"de görünür) |
| sig | İmza (aşağıda) |

## İmza

1. \`sig\` dışındaki alanlar ada göre sıralanır, \`ad=değer\` biçiminde \`&\` ile birleştirilir (değerler URL kodlu).
2. HMAC-SHA256(gizli_anahtar, birleşik_metin) hesaplanır, küçük harf onaltılık yazılır.

## Anahtar değişimi

Ayarlar → Portal entegrasyonu → "Yeni anahtar üret". Eski ve yeni anahtar birlikte geçerlidir; portal yeni anahtara
geçtikten sonra "Eski anahtarı kaldır" ile eski anahtar kapatılır.

## Gömme

Panel yalnız Ayarlar'daki izinli adreslerden gömülebilir (Content-Security-Policy: frame-ancestors).
`;
}
