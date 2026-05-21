import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.graincheck.app',
  appName: 'GrainCheck',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#2E7D32',
      showSpinner: false,
      launchAutoHide: true,
    },
    StatusBar: {
      // Capacitor: 'light' means "for light backgrounds" → produces DARK icons.
      // Opposite of intuition — trap for the unwary.
      style: 'light',
      backgroundColor: '#00000000',
      overlaysWebView: true,
    },
    Keyboard: {
      // 'body' resize lets Capacitor shrink the body element by the
      // keyboard height. Vue's flex layout (height:100% chain from
      // html→body→#app→.app-layout) reflows naturally and iOS Safari
      // does its own scroll-to-focused-input inside the shorter body.
      // Tried 'native' first — it shrinks the WebView frame but iOS's
      // UIScrollView refuses to auto-scroll when contentInset:'never',
      // so the focused input stayed behind the keyboard until JS
      // intervened. 'body' is the canonical Capacitor pattern.
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
  android: {
    allowMixedContent: false,
    minWebViewVersion: 70,
    backgroundColor: '#FFFFFF',
  },
  ios: {
    // 'automatic' lets WKWebView auto-scroll the focused input into
    // view inside its scroll container. With 'never' (the previous
    // value) iOS DISABLES that auto-scroll entirely — body-resize
    // would shrink the body correctly but the focused field would
    // stay at its original scroll position, hidden behind the keyboard,
    // until something else triggered a reflow (typing). Diagnostic
    // overlay confirmed: body.style.h=536, focus.top=660 — input was
    // 124px below the new body bottom because nothing scrolled it.
    contentInset: 'automatic',
    preferredContentMode: 'mobile',
    // Match tab-bar background (white) so the area around the keyboard
    // (top corners + bottom strip) blends with the app menu color
    backgroundColor: '#FFFFFF',
  },
};

export default config;
