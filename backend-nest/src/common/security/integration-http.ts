import { BlockList, isIP } from 'node:net';
import { Agent } from 'undici';

export class IntegrationTargetError extends Error {}

// Node, IPv4 adreslerini eşlenmiş IPv6 kurallarıyla da karşılaştırır.
const yasakV4 = new BlockList();
yasakV4.addSubnet('0.0.0.0', 8);
yasakV4.addSubnet('169.254.0.0', 16);
yasakV4.addSubnet('224.0.0.0', 3);
yasakV4.addAddress('100.100.100.200');
const yasakV6 = new BlockList();
yasakV6.addAddress('::', 'ipv6');
yasakV6.addSubnet('::ffff:0:0', 96, 'ipv6');
yasakV6.addSubnet('fe80::', 10, 'ipv6');
yasakV6.addSubnet('ff00::', 8, 'ipv6');
yasakV6.addAddress('fd00:ec2::254', 'ipv6');

const yerel = new BlockList();
yerel.addSubnet('127.0.0.0', 8, 'ipv4');
yerel.addAddress('::1', 'ipv6');

function httpUrl(deger: string): URL {
  const url = URL.parse(deger);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new IntegrationTargetError('Geçerli bir HTTP(S) entegrasyon adresi gerekli.');
  }
  return url;
}

/** Ayar biçimi: tam köken=IP veya doğrudan IP kullanan tam köken. */
export function integrationTarget(deger: string, izinler: string | undefined) {
  const url = httpUrl(deger);
  for (const kayit of (izinler ?? '').split(',')) {
    const [koken, sabitIp, fazla] = kayit.split('=').map((parca) => parca.trim());
    const izin = URL.parse(koken ?? '');
    if (!izin || izin.origin !== url.origin || izin.pathname !== '/' || izin.username || izin.password || izin.search || izin.hash || fazla !== undefined) continue;

    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const adres = sabitIp ?? hostname;
    const family = isIP(adres);
    if (!family || adres.includes('%') || (isIP(hostname) && hostname !== adres)) break;
    const tip = family === 4 ? 'ipv4' : 'ipv6';
    const yasak = family === 4 ? yasakV4 : yasakV6;
    if (yasak.check(adres, tip) || (process.env.NODE_ENV !== 'test' && yerel.check(adres, tip))) break;
    return { url, adres, family };
  }
  throw new IntegrationTargetError('Entegrasyon hedefi sunucunun izin listesinde yok.');
}

export async function integrationHttp<T>(
  taban: string,
  yol: string,
  izinler: string | undefined,
  init: RequestInit,
  oku: (response: Response) => Promise<T>,
): Promise<T> {
  const { url, adres, family } = integrationTarget(taban, izinler);
  const hedef = httpUrl(`${taban.replace(/\/+$/, '')}/${yol.replace(/^\/+/, '')}`);
  if (hedef.origin !== url.origin) throw new IntegrationTargetError('Entegrasyon adresinin kökeni değişemez.');

  const dispatcher = new Agent({
    connect: {
      rejectUnauthorized: true,
      lookup: (_host, options, callback) => {
        if (options.all) callback(null, [{ address: adres, family }]);
        else callback(null, adres, family);
      },
    },
  });
  try {
    const headers = new Headers(init.headers);
    headers.set('host', hedef.host);
    const opts = { ...init, headers, redirect: 'error' as const, dispatcher };
    return await oku(await fetch(hedef.href, opts));
  } finally {
    await dispatcher.destroy();
  }
}
