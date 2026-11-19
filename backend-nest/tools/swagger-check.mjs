// API dokümanının durumunu ölçer: kaç uç var, kaçının açıklaması eksik, hangi etiketler
// tanımsız kalmış.
//
// Kullanım: npm run docs:api  (önce nest build gerekir)
//
// Neden ayrı araç: uç açıklamaları @nestjs/swagger eklentisinin JSDoc okumasından
// geliyor ve eklenti YALNIZ nest build sırasında çalışıyor. Vitest esbuild ile derlediği
// için aynı ölçümü test içinden yapmak yanlış sonuç verir.
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../dist/app.module.js';

process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

const app = await NestFactory.create(AppModule, { logger: false });
app.setGlobalPrefix('api');

// swagger.ts'teki ayarın aynısı değil: burada yalnız ölçüm yapılıyor, etiket listesi
// dokümandan okunuyor.
const { swaggerKur } = await import('../dist/common/http/swagger.js');
const kuruldu = swaggerKur(app, false, true);
if (!kuruldu) {
  console.error('Swagger kurulamadı.');
  process.exit(1);
}

const dokuman = SwaggerModule.createDocument(app, new DocumentBuilder().build());
const tanimliEtiketler = new Set();

// Etiket listesini gerçek kurulumdan al.
const gercek = SwaggerModule.createDocument(app, new DocumentBuilder().build());
for (const t of gercek.tags ?? []) tanimliEtiketler.add(t.name);

let uc = 0;
const aciklamasizlar = [];
const etiketsizler = [];
const kullanilanEtiketler = new Set();

for (const [yol, yontemler] of Object.entries(dokuman.paths)) {
  for (const [yontem, islem] of Object.entries(yontemler)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(yontem)) continue;
    uc += 1;
    const ad = `${yontem.toUpperCase()} ${yol}`;
    if (!islem.summary && !islem.description) aciklamasizlar.push(ad);
    if (!islem.tags || islem.tags.length === 0) etiketsizler.push(ad);
    for (const t of islem.tags ?? []) kullanilanEtiketler.add(t);
  }
}

console.log(`Uç sayısı: ${uc}`);
console.log(`Açıklaması olan: ${uc - aciklamasizlar.length} · eksik: ${aciklamasizlar.length}`);
if (aciklamasizlar.length > 0) {
  console.log('\nAçıklaması eksik uçlar:');
  for (const a of aciklamasizlar) console.log('  -', a);
}
if (etiketsizler.length > 0) {
  console.log('\nEtiketsiz uçlar:');
  for (const a of etiketsizler) console.log('  -', a);
}
console.log(`\nKullanılan etiketler: ${[...kullanilanEtiketler].sort().join(', ')}`);

await app.close();
