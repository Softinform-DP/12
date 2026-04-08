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

  // Native setup: iOS status bar + keyboard styling, plus
  // keyboardDidShow listener (works on iOS AND Android Capacitor)
  // to scroll the focused input into view at the EXACT moment the
  // WebView resize completes — more reliable than guessing with
  // setTimeout (which fired before the WebView was actually shrunk).
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { Keyboard } = await import('@capacitor/keyboard');

      // iOS-only: status bar + keyboard accessory + style
      if (Capacitor.getPlatform() === 'ios') {
        const { StatusBar, Style } = await import('@capacitor/status-bar');
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setStyle({ style: Style.Light });
        await StatusBar.setBackgroundColor({ color: '#2E7D32' });

        const { KeyboardStyle } = await import('@capacitor/keyboard');
        await Keyboard.setAccessoryBarVisible({ isVisible: false });
        await Keyboard.setStyle({ style: KeyboardStyle.Default });
      }

      // Both platforms: when keyboard appears, give the scroll
      // container an extra bottom padding equal to the keyboard
      // height. Without this, fields near the bottom of a page
      // can't be scrolled to center because there's no virtual
      // room below them — the scroll container is already at its
      // max scrollTop. The padding creates that room.
      Keyboard.addListener('keyboardDidShow', (info) => {
        const main = document.querySelector('.app-content') as HTMLElement | null;
        if (main) {
          const h = (info && typeof info.keyboardHeight === 'number' && info.keyboardHeight > 0)
            ? info.keyboardHeight
            : 320;
          main.style.paddingBottom = h + 'px';
        }
        // Scroll on next frame so the new padding is laid out first
        requestAnimationFrame(() => scrollLastFocusedIntoView());
      });
      Keyboard.addListener('keyboardDidHide', () => {
        const main = document.querySelector('.app-content') as HTMLElement | null;
        if (main) main.style.paddingBottom = '';
      });
    } else {
      // Browser/dev fallback: no Capacitor Keyboard event available,
      // best-effort with a setTimeout aligned to typical mobile keyboard timing.
      document.addEventListener('focusin', () => {
        setTimeout(scrollLastFocusedIntoView, 300);
      }, { passive: true });
    }
  } catch { /* native plugins not critical */ }

  // Auto-scroll focused input into view when keyboard appears.
  //
  // Capacitor's native resize shrinks the WebView, but doesn't
  // auto-scroll the focused input. We track the last focused
  // element here, then scroll to it from the keyboardDidShow
  // listener below (registered inside the native setup block).
  //
  // IMPORTANT: when the input is wrapped in a <label> (rate-cell
  // pattern from Bug 3 fix), the input itself has width:0;opacity:0
  // until :focus-within applies. scrollIntoView on a 0-size element
  // gives an unstable target position — we walk up to the label.
  let lastFocused: HTMLElement | null = null;
  document.addEventListener('focusin', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') return;
    lastFocused = (target.closest('label') as HTMLElement | null) ?? target;
  }, { passive: true });

  function scrollLastFocusedIntoView() {
    if (!lastFocused || !lastFocused.isConnected) return;
    try { lastFocused.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    catch { /* older browsers without smooth */ }
  }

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
