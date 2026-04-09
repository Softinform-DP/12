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
    contentInset: 'never',
    preferredContentMode: 'mobile',
    // Match tab-bar background (white) so the area around the keyboard
    // (top corners + bottom strip) blends with the app menu color
    backgroundColor: '#FFFFFF',
  },
};

export default config;
