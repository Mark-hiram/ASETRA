/**
 * Capacitor configuration for iOS and Android native wrappers.
 *
 * Points the native shell at the live hosted ASETRA web app URL and enables
 * the @capacitor-firebase/authentication plugin for Google-only sign-in.
 * Set CAPACITOR_APP_URL before running `npm run cap:sync` for staging or
 * custom production domains.
 *
 * Note: Typed locally so `npm run lint` succeeds in web/server CI without
 * requiring native mobile CLI packages to be installed on the server.
 */

export const IOS_CAMERA_USAGE_DESCRIPTION =
  'ASETRA uses the camera to scan asset QR codes for physical verification and to power the optional hand-gesture navigation menu. Camera processing for the optional gesture menu stays on your device and is disabled unless you turn it on.';

export const CAPACITOR_ALLOWED_AUTH_HOSTS = [
  'accounts.google.com',
  'oauth2.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'apis.google.com',
  'asetra-prod.firebaseapp.com',
] as const;

interface CapacitorConfigShape {
  appId: string;
  appName: string;
  webDir: string;
  server: {
    url: string;
    cleartext: boolean;
    androidScheme: 'https';
    allowNavigation: string[];
  };
  ios: {
    contentInset: 'automatic';
    limitsNavigationsToAppBoundDomains: boolean;
  };
  android: {
    allowMixedContent: boolean;
    captureInput: boolean;
    webContentsDebuggingEnabled: boolean;
  };
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: boolean;
      providers: string[];
    };
  };
}

function resolveCapacitorAppUrl(): string {
  const raw = (
    process.env.CAPACITOR_APP_URL ||
    process.env.APP_URL ||
    'https://asetra.app'
  ).trim();
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:') {
    throw new Error('CAPACITOR_APP_URL must use https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('CAPACITOR_APP_URL must not contain embedded credentials.');
  }
  return parsed.toString();
}

const config: CapacitorConfigShape = {
  appId: 'com.asetra.app',
  appName: 'ASETRA',
  webDir: 'dist',
  server: {
    url: resolveCapacitorAppUrl(),
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: [...CAPACITOR_ALLOWED_AUTH_HOSTS],
  },
  ios: {
    contentInset: 'automatic',
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    FirebaseAuthentication: {
      // Keeps Firebase JS Auth as the single source of truth so sign_in_provider
      // remains "google.com" and server-side UID/role checks stay identical.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
  },
};

export default config;
