import type { CapacitorConfig } from '@capacitor/cli';

// The Android/iOS app. appId can never change once the app is on Google Play / the App Store.
// The app loads the built site from dist/ and talks to the production API (VITE_API_URL, baked in
// by `npm run build:app`). Its pages run at https://localhost, which the backend's AllowedOrigin
// must list for CORS.
const config: CapacitorConfig = {
  appId: 'com.torlink.app',
  appName: 'Torlink',
  webDir: 'dist',
  // Behind the page while it loads (the app's dark background).
  backgroundColor: '#121110',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    // Light clock and battery icons, on the dark bars set in android's styles.xml.
    SystemBars: { style: 'DARK' },
    // Also shown while the app is open: an owner looking at the calendar still hears of a booking.
    PushNotifications: { presentationOptions: ['badge', 'sound', 'banner'] },
  },
};

export default config;
