import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { router } from './router';
import { i18n } from './i18n';
import { container } from './services/Container';
import { errorLogger } from './services/ErrorLogger';
import App from './App.vue';
import './style.css';

// Guard against double-bootstrap (HMR in dev, defensive in prod).
// All the document/window listeners below are intentionally global
// for the app's lifetime, but if bootstrap ran twice they'd stack up.
let _bootstrapped = false;

async function bootstrap() {
  if (_bootstrapped) return;
  _bootstrapped = true;

  await container.initialize();

  const app = createApp(App);
  const pinia = createPinia();
  app.use(pinia);
  app.use(router);
  app.use(i18n);

  // Forward all unhandled Vue component errors to the ErrorLogger service.
  app.config.errorHandler = (err, _instance, info) => {
    errorLogger.captureException(err, { componentInfo: info });
  };

  app.mount('#app');

  // Load saved settings (country, language, theme) immediately after mount
  const { useSettingsStore } = await import('./ui/stores/useSettingsStore');
  const settingsStore = useSettingsStore();
  await settingsStore.load();

  // Load paywall subscription state
  const { paywall } = await import('./services/Paywall');
  await paywall.load();

  // ─── Native setup + canonical keyboard handling ───
  //
  // After several failed attempts with scrollIntoView and various
  // Capacitor resize modes (none of which reliably worked on iOS
  // WKWebView), the working solution is the one used in production
  // Capacitor+Vue apps:
  //
  //   1. Capacitor.Keyboard.resize: 'none' (we manage layout ourselves)
  //   2. Listen to keyboardWillShow (NOT keyboardDidShow — Will fires
  //      synchronously with the keyboard animation start, so our CSS
  //      transition can ride along)
  //   3. Calculate how much the focused element needs to move up
  //   4. Apply CSS `transform: translateY(-Npx)` to .app-layout —
  //      this is GPU-accelerated, doesn't trigger reflow, doesn't
  //      depend on scroll containers, and moves the entire layout
  //      including the tab-bar so both stay above the keyboard
  //   5. On keyboardWillHide reset the transform
  //   6. Re-apply on focusin while keyboard stays up (switching fields)
  let keyboardOpen = false;
  let currentKbHeight = 0;

  function applyKeyboardOffset() {
    const layout = document.querySelector('.app-layout') as HTMLElement | null;
    if (!layout) return;
    const focused = document.activeElement as HTMLElement | null;
    if (!focused || (focused.tagName !== 'INPUT' && focused.tagName !== 'TEXTAREA')) {
      layout.style.transform = '';
      return;
    }
    // Use the wrapping <label> when available — the rate-cell input
    // is a 0×0 ghost, so its rect is unstable. The label has the
    // real layout box the user actually tapped.
    const target = (focused.closest('label') as HTMLElement | null) ?? focused;
    const rect = target.getBoundingClientRect();
    const visibleBottom = window.innerHeight - currentKbHeight;
    const margin = 20;
    if (rect.bottom + margin > visibleBottom) {
      const offset = Math.round((rect.bottom + margin) - visibleBottom);
      layout.style.transition = 'transform 0.25s cubic-bezier(0.32, 0, 0.68, 1)';
      layout.style.transform = 'translateY(-' + offset + 'px)';
    } else {
      layout.style.transform = '';
    }
  }

  function resetKeyboardOffset() {
    const layout = document.querySelector('.app-layout') as HTMLElement | null;
    if (!layout) return;
    layout.style.transition = 'transform 0.25s cubic-bezier(0.32, 0, 0.68, 1)';
    layout.style.transform = '';
  }

  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.getPlatform() === 'ios') {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setStyle({ style: Style.Light });
      await StatusBar.setBackgroundColor({ color: '#2E7D32' });

      const { Keyboard, KeyboardStyle } = await import('@capacitor/keyboard');
      await Keyboard.setAccessoryBarVisible({ isVisible: false });
      await Keyboard.setStyle({ style: KeyboardStyle.Default });
    }
    if ((await import('@capacitor/core')).Capacitor.isNativePlatform()) {
      const { Keyboard } = await import('@capacitor/keyboard');
      Keyboard.addListener('keyboardWillShow', (info) => {
        keyboardOpen = true;
        currentKbHeight = info.keyboardHeight;
        // Defer one frame so the focused element rect is settled
        requestAnimationFrame(applyKeyboardOffset);
      });
      Keyboard.addListener('keyboardWillHide', () => {
        keyboardOpen = false;
        currentKbHeight = 0;
        resetKeyboardOffset();
      });
    }
  } catch { /* native plugins not critical */ }

  // When the user taps from one field to another while keyboard is up,
  // keyboardWillShow does NOT fire again (keyboard stays). We re-apply
  // the offset on focusin so the new field gets centered.
  document.addEventListener('focusin', () => {
    if (keyboardOpen) requestAnimationFrame(applyKeyboardOffset);
  }, { passive: true });

  // ─── DEBUG OVERLAY (temporary, for keyboard diagnostics) ───
  installKeyboardDebugOverlay();

  // Universal tap-outside-to-dismiss-keyboard pattern.
  // (works on iOS Notes, Settings, every modern app)
  //
  // Critical: tapping a <label> that wraps a focusable input/textarea
  // is NOT a "tap outside" — it's a request to focus another input.
  // We must NOT blur the current input in that case, otherwise iOS
  // would dismiss the keyboard, fire keyboardDidHide, then the new
  // focus would fire keyboardDidShow — creating a visible hide/show
  // jank between every two fields. iOS natively keeps the keyboard
  // up when moving between inputs; we must not interfere.
  document.addEventListener('pointerdown', (e) => {
    const active = document.activeElement;
    if (!active) return;
    const tag = active.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    const target = e.target as Element | null;
    if (!target) return;
    // Tap on the same input (or its descendants) — keep focus
    if (active.contains(target) || target === active) return;
    // Tap on another raw input/textarea — let focus move naturally
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
    // Tap on any input-related ancestor — keep focus
    if (target.closest('input, textarea, .form-input, .form-select')) return;
    // Tap on a <label> that wraps an input/textarea — that's a
    // focus-proxy, treat as tap-on-input not tap-outside.
    // (rate-cell pattern: <label><span/><input style="width:0"/></label>)
    const labelEl = target.closest('label') as HTMLLabelElement | null;
    if (labelEl && labelEl.querySelector('input, textarea')) return;
    (active as HTMLElement).blur();
  }, { passive: true });

  // Register service worker for offline support
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // SW registration failed — app works fine without it
    });
  }
}

/**
 * Temporary debug overlay for diagnosing the iOS keyboard layout bug.
 * Shows live values for window/visualViewport/body/tab-bar dimensions
 * and the focused element's bounding rect. User screenshots this with
 * the keyboard open so we can see exactly what the layout is doing.
 */
function installKeyboardDebugOverlay(): void {
  const box = document.createElement('div');
  box.id = 'kbdebug';
  box.style.cssText = [
    'position:fixed', 'top:env(safe-area-inset-top,0)', 'right:0',
    'z-index:99999', 'background:rgba(0,0,0,0.85)', 'color:#0f0',
    'font:10px/1.3 monospace', 'padding:6px 8px',
    'pointer-events:none', 'max-width:60vw', 'white-space:pre',
    'border-bottom-left-radius:8px',
  ].join(';');
  document.body.appendChild(box);

  function refresh() {
    const vv = window.visualViewport;
    const tab = document.querySelector('.tab-bar') as HTMLElement | null;
    const appEl = document.getElementById('app');
    const layout = document.querySelector('.app-layout') as HTMLElement | null;
    const focused = document.activeElement as HTMLElement | null;
    const body = document.body;
    const bodyRect = body.getBoundingClientRect();
    const bodyComputed = getComputedStyle(body);
    const lines: string[] = [];
    lines.push('win.innerH=' + window.innerHeight);
    if (vv) lines.push('vv.h=' + Math.round(vv.height));
    lines.push('body.off.h=' + body.offsetHeight);
    lines.push('body.rect.h=' + Math.round(bodyRect.height));
    lines.push('body.cmp.h=' + bodyComputed.height);
    lines.push('body.style.h=' + (body.style.height || '-'));
    lines.push('body.cmp.pos=' + bodyComputed.position);
    if (appEl) lines.push('#app.h=' + appEl.offsetHeight);
    if (layout) lines.push('layout.h=' + layout.offsetHeight);
    if (tab) {
      const r = tab.getBoundingClientRect();
      lines.push('tab.top=' + Math.round(r.top) + ' h=' + Math.round(r.height));
    }
    if (focused && (focused.tagName === 'INPUT' || focused.tagName === 'TEXTAREA')) {
      const r = focused.getBoundingClientRect();
      lines.push('foc.top=' + Math.round(r.top) + ' bot=' + Math.round(r.bottom));
    }
    box.textContent = lines.join('\n');
  }

  refresh();
  setInterval(refresh, 250);
  window.addEventListener('resize', refresh);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', refresh);
    window.visualViewport.addEventListener('scroll', refresh);
  }
  document.addEventListener('focusin', refresh, { passive: true });
  document.addEventListener('focusout', refresh, { passive: true });
}

bootstrap().catch((err) => {
  errorLogger.captureException(err, { context: 'bootstrap' });
  // Show error on screen so white screen is diagnosable
  const el = document.getElementById('app');
  if (el) {
    el.innerHTML = `<div style="padding:20px;font-family:sans-serif;color:#d32f2f;">
      <h3>App failed to start</h3>
      <pre style="white-space:pre-wrap;font-size:12px;">${err?.message || err}\n${err?.stack || ''}</pre>
    </div>`;
  }
});
