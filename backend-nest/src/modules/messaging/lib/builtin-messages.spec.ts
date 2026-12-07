import { describe, expect, it } from 'vitest';
import { epostaSablonu, smsSablonu, yerlesikOku } from './builtin-messages.js';
import { VARSAYILAN_METIN } from './sms-text.js';

describe('yerleşik metin seçimi', () => {
  it('SMS: şablon gövdesi > kurumun metni > koddaki metin', () => {
    const ayar = { sms: { invite: 'KURUM {link}' } };
    expect(smsSablonu('ŞABLON {link}', 'invite', ayar)).toBe('ŞABLON {link}');
    expect(smsSablonu(null, 'invite', ayar)).toBe('KURUM {link}');
    expect(smsSablonu(null, 'reminder', ayar)).toBe(VARSAYILAN_METIN.reminder);
    expect(smsSablonu(null, 'invite', null)).toBe(VARSAYILAN_METIN.invite);
  });

  it('e-posta: şablon çifti > kurumun metni > null (kod metni)', () => {
    const ayar = { email: { invite: { subject: 'K', body: 'G {link}' } } };
    expect(epostaSablonu('S', 'B', 'invite', ayar)).toEqual({ subject: 'S', body: 'B' });
    expect(epostaSablonu(null, 'B', 'invite', ayar)).toEqual({ subject: 'K', body: 'G {link}' });
    expect(epostaSablonu(null, null, 'reminder', ayar)).toBeNull();
  });

  it('bozuk ayar yok sayılır', () => {
    expect(yerlesikOku('x')).toEqual({});
    expect(yerlesikOku({ sms: { invite: 5 }, email: { invite: { subject: 'a' } } })).toEqual({});
  });
});
