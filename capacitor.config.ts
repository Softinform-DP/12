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
      resize: 'native',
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
