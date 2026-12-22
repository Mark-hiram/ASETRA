# ASETRA Native Wrapper Build Guide (Windows Desktop, iOS, Android)

ASETRA stays a hosted web app with zero changes to the existing web sign-in, CSP, CORS, or Render `build`/`start` commands. The Electron (Windows) and Capacitor (iOS/Android) wrappers load the live hosted HTTPS URL while preserving Google-only authentication, the single Platform Admin rule, and server-side Firebase UID verification.

---

## 1. Prerequisites & Local Tooling

Install native wrapper tools **only on your local build machine** (do not add them to Render's production build):

```bash
# Windows desktop packaging tools
npm install --no-save electron electron-builder

# Capacitor mobile CLI and plugins
npm install --no-save @capacitor/cli @capacitor/core @capacitor/ios @capacitor/android @capacitor-firebase/authentication
```

No secrets, keystores, `.p12` certificates, `GoogleService-Info.plist`, or `google-services.json` files should ever be committed to this repository.

---

## 2. Set the Live App URL

Both wrappers point at the deployed HTTPS URL of your ASETRA server (for example, your Render or custom domain).

- **Electron**: Set `ELECTRON_APP_URL` in your environment, **or** update `electron/config.json` before packaging:
  ```json
  {
    "appUrl": "https://your-production-domain.com"
  }
  ```
  Remote URLs must use `https://`. Plain `http://` is permitted only for `localhost` or `127.0.0.1` during local development.
- **Capacitor**: Set `CAPACITOR_APP_URL` before running `npm run cap:sync`. It must use `https://`.

Make sure the live app domain is listed under **Firebase Console → Authentication → Settings → Authorized domains**.

---

## 3. Windows Desktop App (Electron NSIS `Setup.exe`)

### How it works
- Entry point: `electron/main.cjs` with isolated preload `electron/preload.cjs` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`).
- Loads `ELECTRON_APP_URL` and falls back to `electron/offline.html` when unreachable, with a **Try Again** button.
- Navigation is strictly restricted to the configured app origin and Google/Firebase auth hosts (`accounts.google.com`, `*.googleapis.com` auth endpoints, and `firebase-applet-config.json`'s `authDomain`). All other `http(s)` links open in the default system browser.
- **Google Sign-In**: Google blocks OAuth inside embedded webviews. Clicking **Sign in with Google** inside Electron:
  1. Generates a random CSRF `state` nonce (5-minute TTL) and opens `{ELECTRON_APP_URL}/?native_auth=electron&state=...` in the user's system browser.
  2. The user signs in with Google in the real browser.
  3. The browser POSTs the Google ID token to `POST /api/auth/native/handoff` (protected by Google-only, verified-email Firebase Auth) and receives a **single-use, 60-second opaque code**.
  4. The browser redirects to `asetra://auth-callback?code=...&state=...` (no raw tokens ever appear in the deep link).
  5. Electron validates the protocol, host, path, and CSRF `state`, redeems the code via `POST /api/auth/native/redeem`, and completes `signInWithCredential` with Google credentials—preserving `sign_in_provider: "google.com"`, Firebase UID, and all server-side rules.

> **Multi-instance deployment note:** The handoff code store in `src/server/routes/nativeAuth.ts` is in-memory and works out of the box on a single Render/Cloud Run instance. If you scale horizontally to multiple instances, move that short-lived 60-second store to Redis or PostgreSQL.

### Run locally against your dev server
```bash
# Terminal 1: start the web app on port 3000
npm run dev

# Terminal 2: launch the Electron wrapper against localhost
ELECTRON_APP_URL=http://localhost:3000 npm run electron:dev
```
*(On Windows PowerShell: `$env:ELECTRON_APP_URL="http://localhost:3000"; npm run electron:dev`)*

### Build the Windows installer (`Setup.exe`)
1. Confirm `electron/config.json` has your production `https://` URL.
2. Confirm `electron/icon.ico` exists (generated from `public/pwa-512x512.png`).
3. Run:
   ```bash
   npm run electron:build
   ```
4. The installer is written to:
   ```text
   release/ASETRA-Setup-<version>.exe
   ```
5. Running `Setup.exe` registers the `asetra://` custom protocol handler on Windows and creates Desktop and Start Menu shortcuts.

*(Optional)* For Windows SmartScreen trust in production, configure code signing (`CSC_LINK` and `CSC_KEY_PASSWORD` environment variables) with an OV/EV Windows code-signing certificate outside the repository.

---

## 4. iOS & Android Wrappers (Capacitor)

### Initial project generation (one-time per platform)
```bash
# Build web assets for Capacitor's webDir
npm run build

# Add native platform folders (run iOS steps on macOS)
npx cap add ios
npx cap add android
```

### Sync config and plugins
```bash
CAPACITOR_APP_URL=https://your-production-domain.com npm run cap:sync
```

### iOS setup and opening in Xcode (macOS required)
1. Download `GoogleService-Info.plist` from **Firebase Console → Project Settings → Your iOS app (`com.asetra.app`)** and drag it into **Xcode → App → App** (do not commit it).
2. Add the camera usage description from `capacitor/ios-Info.plist.fragment.xml` into `ios/App/App/Info.plist`:
   - Key: `NSCameraUsageDescription`
   - Purpose: explains QR code asset scanning and the optional on-device hand-gesture menu.
3. Add the `REVERSED_CLIENT_ID` value from `GoogleService-Info.plist` under **Xcode → Target (App) → Info → URL Types** so Google Sign-In returns to the app.
4. Open the iOS workspace in Xcode:
   ```bash
   npm run cap:open:ios
   ```
5. Select your simulator or physical iPhone and press **Run**.

### Android setup
1. Register Android app `com.asetra.app` in **Firebase Console → Project Settings**, add your debug and release SHA-1 / SHA-256 fingerprints, and download `google-services.json` into `android/app/` (do not commit it).
2. Merge `capacitor/android-permissions.fragment.xml` into `android/app/src/main/AndroidManifest.xml` for camera QR scanning and the optional gesture menu.
3. Open Android Studio with `npx cap open android` and run or build a signed App Bundle (`.aab`).

---

## 5. What Requires a Paid Apple Developer Account

| Capability | Free Apple ID | Paid Apple Developer Program ($99/year) |
| --- | --- | --- |
| Open project in Xcode & run on iOS Simulator | Yes | Yes |
| Install on a personal iPhone via USB (7-day provisioning expiry) | Yes (limited) | Yes (1-year provisioning) |
| Custom signing certificates & distribution profiles | No | Yes |
| **TestFlight** beta testing for staff/customers | No | Yes |
| **App Store** submission & public release | No | Yes |
| Associated Domains / Universal Links | No | Yes |
| Push Notifications (APNs) | No | Yes |
| App Store Connect API / CI automated iOS builds | No | Yes |
| Enterprise internal distribution outside App Store | No | Apple Developer Enterprise Program ($299/year) |

A **macOS computer with Xcode** is required to compile and sign iOS builds (or use a hosted macOS CI runner).
