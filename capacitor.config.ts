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
    // Match body --color-bg so the area below the keyboard
    // (where iOS native frame ends) blends seamlessly with the app
    backgroundColor: '#F5F5F5',
  },
};

export default config;
