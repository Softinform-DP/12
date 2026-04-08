import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { router } from './router';
import { i18n } from './i18n';
import { container } from './services/Container';
import { errorLogger } from './services/ErrorLogger';
import App from './App.vue';
import './style.css';

async function bootstrap() {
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

  // iOS native setup: status bar styling + keyboard handling
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.getPlatform() === 'ios') {
      // Status bar: green background, light icons, NOT overlaying webview
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setStyle({ style: Style.Light });
      await StatusBar.setBackgroundColor({ color: '#2E7D32' });

      // Hide system keyboard accessory bar
      // Use Default keyboard style — adapts to user's iOS system theme
      const { Keyboard, KeyboardStyle } = await import('@capacitor/keyboard');
      await Keyboard.setAccessoryBarVisible({ isVisible: false });
      await Keyboard.setStyle({ style: KeyboardStyle.Default });
    }
  } catch { /* native plugins not critical */ }

  // Auto-scroll focused input into view when keyboard appears.
  // Capacitor's native resize shrinks the WebView but doesn't
  // auto-scroll the focused input — we do it manually after the
  // keyboard animation finishes (~250ms on iOS).
  //
  // IMPORTANT: when the input is wrapped in a <label> (rate-cell
  // pattern from Bug 3 fix), the input itself has width:0;opacity:0
  // until :focus-within applies. scrollIntoView on a 0-size element
  // gives an unstable target position. Scroll to the parent <label>
  // instead — it has the real layout box the user actually tapped.
  document.addEventListener('focusin', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') return;
    const scrollTarget = (target.closest('label') as HTMLElement | null) ?? target;
    setTimeout(() => {
      try { scrollTarget.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
      catch { /* older browsers without smooth */ }
    }, 300);
  }, { passive: true });

  // Universal tap-outside-to-dismiss-keyboard pattern
  // (works on iOS Notes, Settings, every modern app)
  document.addEventListener('pointerdown', (e) => {
    const active = document.activeElement;
    if (!active) return;
    const tag = active.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    const target = e.target as Element | null;
    if (!target) return;
    // Don't dismiss if user clicks the same input or its label
    if (active.contains(target) || target === active) return;
    // Don't dismiss if user clicks another input (focus naturally moves)
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
    if (target.closest('input, textarea, .form-input, .form-select')) return;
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
