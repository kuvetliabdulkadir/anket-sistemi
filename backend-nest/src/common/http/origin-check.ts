// CSRF ek katmanı (27 Kasım): değiştiren isteklerde (POST/PUT/PATCH/DELETE) isteğin geldiği köken
// izinli listede değilse 403 ORIGIN_FORBIDDEN.
//
// Neden: oturum çerezi SameSite=Lax (doldurmada Strict). SameSite, aynı ana alan adının BAŞKA bir alt
// alan adından (ör. kurumun başka bir sitesi) gelen isteği "aynı site" sayar ve çerezi ekler.
// Tarayıcı değiştiren isteklerde Origin başlığını her zaman gönderir; onu biz denetleriz.
//
// Kural:
//   - GET / HEAD / OPTIONS denetlenmez (değiştirmez; CORS ön isteği OPTIONS).
//   - Origin varsa o; yoksa Referer'ın kökeni. "null" köken (sandbox iframe, file://) izinli DEĞİL.
//   - İkisi de yoksa geçer: tarayıcı dışı istemci (curl, betik, sunucudan sunucuya). CSRF tarayıcıdan
//     gelir ve tarayıcı bu isteklerde Origin'i atlamaz.
//   - İzinli kökenler: PANEL_URL, FILL_URL ve CORS_ORIGINS (main.ts ile aynı kaynaklar).
import type { NextFunction, Request, Response } from 'express';

const DENETLENMEZ = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Adresin kökeni (şema + alan adı + port); bozuksa null. */
function koken(adres: string | undefined): string | null {
  if (!adres) return null;
  try {
    return new URL(adres).origin;
  } catch {
    return null;
  }
}

/** Ortamdan izinli köken kümesi. */
export function izinliKokenler(
  al: (k: string) => string | undefined,
): Set<string> {
  const liste = [
    al('PANEL_URL') ?? 'http://localhost:5173',
    al('FILL_URL') ?? 'http://localhost:5174',
    ...(al('CORS_ORIGINS') ?? '').split(','),
  ];
  return new Set(
    liste.map((x) => koken(x.trim())).filter((x): x is string => !!x),
  );
}

/** İsteğin geldiği köken: Origin, yoksa Referer; ikisi de yoksa null. "null" olduğu gibi döner. */
export function istekKokeni(h: {
  origin?: string;
  referer?: string;
}): string | null {
  if (typeof h.origin === 'string' && h.origin)
    return h.origin === 'null' ? 'null' : (koken(h.origin) ?? 'null');
  if (typeof h.referer === 'string' && h.referer)
    return koken(h.referer) ?? 'null';
  return null;
}

/** Değiştiren istek izinli kökenden mi (ya da tarayıcı dışından mı). */
export function kokenUygun(
  yontem: string,
  k: string | null,
  izinli: ReadonlySet<string>,
): boolean {
  if (DENETLENMEZ.has(yontem.toUpperCase())) return true;
  if (k === null) return true;
  return izinli.has(k);
}

/** Express ara katmanı; main.ts'te bütün rotalardan önce kurulur. */
export function kokenDenetimi(izinli: ReadonlySet<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const k = istekKokeni({
      origin: req.headers.origin,
      referer: req.headers.referer,
    });
    if (kokenUygun(req.method, k, izinli)) return next();
    res.status(403).json({ code: 'ORIGIN_FORBIDDEN' });
  };
}
