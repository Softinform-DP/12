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
      style: 'light',
      backgroundColor: '#2E7D32',
    },
    Keyboard: {
      // 'none' = Capacitor does NOT touch the layout. We handle the
      // keyboard ourselves via CSS transform on .app-layout in main.ts
      // (keyboardWillShow listener). This is the canonical pattern
      // from real Capacitor+Vue apps in production — body/native
      // resize modes have known unreliable scroll-to-focused-input
      // behavior on iOS WKWebView regardless of contentInset setting.
      resize: 'none',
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
