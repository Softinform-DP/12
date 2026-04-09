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

      // Both platforms: re-scroll on Capacitor's keyboardDidShow as
      // belt-and-suspenders alongside the visualViewport listener
      // above. Two triggers cover the case where one fires before
      // the layout has actually settled.
      Keyboard.addListener('keyboardDidShow', () => {
        requestAnimationFrame(() => scrollLastFocusedIntoView());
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

  /**
   * Scroll the last focused element into the actually-usable viewport.
   *
   * "Usable" = visualViewport MINUS overlays that sit inside it but
   * cover the bottom of .app-content. Right now that's the bottom
   * .tab-bar (flex-shrink:0 inside .app-layout). Without subtracting
   * its height, fields near the tab-bar are technically "in viewport"
   * but visually behind the tab strip until something else (like an
   * input event triggering Vue reactivity) forces a reflow.
   */
  function scrollLastFocusedIntoView() {
    if (!lastFocused || !lastFocused.isConnected) return;
    const vv = window.visualViewport;
    const rect = lastFocused.getBoundingClientRect();
    const margin = 16; // breathing room around the focused element

    // Subtract the bottom tab-bar height from the usable area —
    // it sits inside the visualViewport but overlays .app-content.
    const tabBar = document.querySelector('.tab-bar') as HTMLElement | null;
    const tabBarH = tabBar ? tabBar.offsetHeight : 0;

    if (vv) {
      const visibleTop = vv.offsetTop;
      const visibleBottom = vv.offsetTop + vv.height - tabBarH;
      let delta = 0;
      if (rect.bottom > visibleBottom - margin) {
        delta = rect.bottom - (visibleBottom - margin);
      } else if (rect.top < visibleTop + margin) {
        delta = rect.top - (visibleTop + margin);
      }
      if (delta !== 0) {
        const scroller =
          (lastFocused.closest('.app-content') as HTMLElement | null) ||
          document.scrollingElement as HTMLElement | null ||
          document.documentElement;
        if (scroller) {
          scroller.scrollBy({ top: delta, behavior: 'smooth' });
        }
      }
      return;
    }

    // Fallback for browsers without visualViewport (rare in 2025+)
    try { lastFocused.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    catch { /* very old browsers */ }
  }

  // visualViewport.resize fires whenever the visible area actually
  // changes — guaranteed to be after the WebView has been resized,
  // unlike Capacitor's keyboardDidShow which can fire too early on
  // some iOS versions. We attach this immediately so it works in
  // browser/dev mode too.
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      // Only scroll if there's still a focused input — otherwise the
      // resize was caused by something else (rotation, zoom).
      const active = document.activeElement;
      if (!active) return;
      if (active.tagName !== 'INPUT' && active.tagName !== 'TEXTAREA') return;
      requestAnimationFrame(() => scrollLastFocusedIntoView());
    });
  }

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
