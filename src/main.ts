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

  // Native setup: iOS status bar + keyboard styling.
  //
  // Keyboard scroll-to-focused-input is handled NATIVELY by iOS Safari
  // because Capacitor's Keyboard.resize:'body' shrinks the body element
  // when the keyboard appears. Vue's flex layout (height:100% chain)
  // reflows automatically, and iOS scrolls the focused input into view
  // inside the now-shorter scroll container — no JS dance needed.
  try {
    const { Capacitor } = await import('@capacitor/core');
    const platform = Capacitor.getPlatform();

    // Tag html with platform so CSS can conditionally apply rules.
    // Android: env(safe-area-inset-bottom) on tab-bar + inset-top on
    // app-layout (iOS handles both natively via contentInset:'automatic'
    // + WebView safe-area behavior).
    document.documentElement.classList.add(`platform-${platform}`);

    // Modern content-first design: dark status-bar icons over the
    // light app background. Capacitor naming: Style.Light means "for
    // LIGHT backgrounds" (→ dark icons). Opposite of intuition.
    if (platform === 'ios' || platform === 'android') {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      await StatusBar.setStyle({ style: Style.Light });

      if (platform === 'android') {
        // Android edge-to-edge: transparent status bar, webview extends
        // to the top of the screen. CSS env(safe-area-inset-top) on
        // app-layout reserves space so content doesn't collide with the
        // system icons.
        await StatusBar.setOverlaysWebView({ overlay: true });
        await StatusBar.setBackgroundColor({ color: '#00000000' });
      }
    }

    if (platform === 'ios') {
      const { Keyboard, KeyboardStyle, KeyboardResize } = await import('@capacitor/keyboard');
      await Keyboard.setAccessoryBarVisible({ isVisible: false });
      await Keyboard.setStyle({ style: KeyboardStyle.Default });
      // Explicit resize mode: native shrinks WebView when keyboard appears.
      // Combined with env(keyboard-inset-height) on BottomSheet (FB-002),
      // textarea inside fixed-bottom sheet stays visible above the keyboard.
      await Keyboard.setResizeMode({ mode: KeyboardResize.Native });
    }
  } catch { /* native plugins not critical */ }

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
    // Tap on any input-related ancestor — keep focus.
    // v72.3 ROOT CAUSE: AppInput renders <div.input-wrapper><input.form-input>
    // <span.input-suffix>т/%/₴</span></div>. Tapping the suffix or wrapper padding
    // (NOT the raw input) fell through to blur() → keyboard dismissed → next focus
    // re-showed it → visible grey keyboard flash between/within fields. Adding
    // .input-wrapper + .input-suffix keeps the keyboard up. (Was the real flicker.)
    if (target.closest('input, textarea, .form-input, .form-select, .input-wrapper, .input-suffix')) return;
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
