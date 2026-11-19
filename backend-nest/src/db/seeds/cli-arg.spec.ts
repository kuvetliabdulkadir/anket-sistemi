// cli-arg.ts testleri. Buradaki kural gerçek bir arızadan çıktı:
// "npm run seed:admin -- <eposta> 'Deneme123!'" komutu veritabanına
// "Deneme123^!" yazıyordu; kullanıcı doğru parolayla giriş yapamıyordu.
import { describe, expect, it } from 'vitest';
import { cmdKacisiniCoz } from './cli-arg.js';

describe('cmdKacisiniCoz', () => {
  it('özel karakterin önüne konan kaçışı kaldırır (arızanın ta kendisi)', () => {
    expect(cmdKacisiniCoz('Deneme123^!')).toBe('Deneme123!');
  });

  it('adlara yapışan kaçışları atar', () => {
    expect(cmdKacisiniCoz('^Ad^ Soyad^')).toBe('Ad Soyad');
  });

  it('gerçek şapka karakterini korur (cmd onu ikizler)', () => {
    expect(cmdKacisiniCoz('Parola^^abc')).toBe('Parola^abc');
  });

  it('kaçış yoksa metni olduğu gibi bırakır', () => {
    expect(cmdKacisiniCoz('Normal123')).toBe('Normal123');
    expect(cmdKacisiniCoz('Anket2026Panel')).toBe('Anket2026Panel');
  });

  it('baş/son boşluğu atar ama aradaki boşluğa dokunmaz', () => {
    expect(cmdKacisiniCoz('  Ad Soyad  ')).toBe('Ad Soyad');
  });

  it('boş metinle çalışır', () => {
    expect(cmdKacisiniCoz('')).toBe('');
  });

  it('parolanın ortasındaki kaçışlanmış karakterleri tek tek çözer', () => {
    expect(cmdKacisiniCoz('a^&b^|c^!')).toBe('a&b|c!');
  });
});
