import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The phone app: the portrait build (`ng build -c production,mobile`) in Capacitor's WebView, as an
 * installable Android APK. CapacitorHttp sends `fetch` natively, so Showdown's login server, its ladder
 * and its sprite server (which only allow CORS from Showdown's own site) answer as they do on the
 * console. The page is drawn edge to edge under the status bar (viewport-fit=cover): SystemBars passes
 * the safe-area insets to `env(safe-area-inset-*)`, which the phone stage reads (phone-stage.ts), and
 * the light icons suit the purple header.
 */
const config: CapacitorConfig = {
  appId: 'dev.inlinesolutions.showdownbrewser',
  appName: 'Showdown Mobile',
  webDir: 'dist/mobile/browser',
  plugins: {
    CapacitorHttp: { enabled: true },
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover', style: 'DARK' },
  },
};

export default config;
