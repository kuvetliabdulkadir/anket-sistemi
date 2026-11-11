// Yalnız tanıtım sürümü: seçilen rolü hatırlar (gerçek giriş paneli yerine).
// Gerçek sürümde (API_MODE=live) bu dosya kullanılmaz; kimlik oturum çerezinden gelir.
import type { DemoRole } from '@anket/api';
import { DEMO } from './config';

// Eski çağrı yerleri bozulmasın diye buradan da verilir; tek kaynak config.ts.
export { DEMO };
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
