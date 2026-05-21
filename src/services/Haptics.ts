/**
 * Centralized haptic feedback wrapper.
 *
 * Strategy:
 *   - Native (iOS/Android via Capacitor): `@capacitor/haptics` impact/notification.
 *   - Web with Vibration API support: `navigator.vibrate(ms)` (Android Chrome).
 *   - Anywhere else (desktop Safari/Firefox): silent no-op.
 *
 * All methods are fire-and-forget — they NEVER throw, even if the platform
 * doesn't support haptics. Calls are dynamic so missing plugin on web bundle
 * doesn't break the import graph.
 *
 * Use cases:
 *   - `light()` — successful save, toggle on, micro-confirmation.
 *   - `medium()` — primary action complete (receive/dispatch).
 *   - `heavy()` — destructive confirm, archive.
 *   - `success()` — toast.success, optimistic UI accept.
 *   - `warning()` — non-fatal issue (e.g. over-balance dispatch attempt).
 *   - `error()` — toast.error, persistence failure.
 *   - `selection()` — dropdown change, picker move (very light tick).
 */

type ImpactStyle = 'light' | 'medium' | 'heavy';
type NotificationType = 'success' | 'warning' | 'error';

let nativeReady: Promise<{
  impact?: (style: ImpactStyle) => Promise<void>;
  notify?: (type: NotificationType) => Promise<void>;
  select?: () => Promise<void>;
} | null> | null = null;

/** Lazily resolve native plugin. Cached across calls. */
function getNative() {
  if (nativeReady) return nativeReady;
  nativeReady = (async () => {
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) return null;
      const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
      return {
        impact: (style: 'light' | 'medium' | 'heavy') =>
          Haptics.impact({ style: style === 'light' ? ImpactStyle.Light : style === 'heavy' ? ImpactStyle.Heavy : ImpactStyle.Medium }),
        notify: (type: 'success' | 'warning' | 'error') =>
          Haptics.notification({
            type: type === 'success' ? NotificationType.Success
              : type === 'error' ? NotificationType.Error
              : NotificationType.Warning,
          }),
        select: () => Haptics.selectionStart().then(() => Haptics.selectionEnd()),
      };
    } catch {
      return null;
    }
  })();
  return nativeReady;
}

/** Web Vibration API fallback (Android Chrome / Edge / Firefox). */
function webVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    /* ignore */
  }
}

/** Short tap — light impact ~10ms. */
export async function hapticLight(): Promise<void> {
  const n = await getNative();
  if (n?.impact) { n.impact('light').catch(() => {}); return; }
  webVibrate(15);
}

/** Medium tap — primary action complete ~25ms. */
export async function hapticMedium(): Promise<void> {
  const n = await getNative();
  if (n?.impact) { n.impact('medium').catch(() => {}); return; }
  webVibrate(30);
}

/** Strong tap — destructive confirm ~40ms. */
export async function hapticHeavy(): Promise<void> {
  const n = await getNative();
  if (n?.impact) { n.impact('heavy').catch(() => {}); return; }
  webVibrate(50);
}

/** iOS-style success notification (two-tap rhythm). */
export async function hapticSuccess(): Promise<void> {
  const n = await getNative();
  if (n?.notify) { n.notify('success').catch(() => {}); return; }
  webVibrate([15, 60, 15]);
}

/** iOS-style warning notification (double-tap). */
export async function hapticWarning(): Promise<void> {
  const n = await getNative();
  if (n?.notify) { n.notify('warning').catch(() => {}); return; }
  webVibrate([20, 80, 20]);
}

/** iOS-style error notification (three-tap rhythm). */
export async function hapticError(): Promise<void> {
  const n = await getNative();
  if (n?.notify) { n.notify('error').catch(() => {}); return; }
  webVibrate([15, 30, 15, 30, 25]);
}

/** Very light selection tick — picker move, segmented control switch. */
export async function hapticSelection(): Promise<void> {
  const n = await getNative();
  if (n?.select) { n.select().catch(() => {}); return; }
  webVibrate(5);
}
