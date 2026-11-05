// Yalnız tanıtım sürümü: seçilen rolü hatırlar (portal olmadığı için).
// Gerçek sürümde bu dosya kullanılmaz; kimlik portaldan HMAC ile gelir.
import type { DemoRole } from '@anket/api';

export const DEMO = import.meta.env.VITE_DEMO !== 'false';
const KEY = 'anket-demo-role';

/** Kayıtlı rol (tarayıcı izin vermezse varsayılan: İK) */
export function getDemoRole(): DemoRole {
  try {
    return (localStorage.getItem(KEY) as DemoRole) || 'ik';
  } catch {
    return 'ik';
  }
}

export function saveDemoRole(role: DemoRole) {
  try {
    localStorage.setItem(KEY, role);
  } catch {
    /* gizli pencerede yazılamayabilir; sorun değil */
  }
}
