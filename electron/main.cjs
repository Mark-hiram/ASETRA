'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const {
  AUTH_STATE_TTL_MS,
  NATIVE_AUTH_PROTOCOL,
  buildAllowedHosts,
  buildSystemBrowserAuthUrl,
  createAuthState,
  findAuthCallbackInArgv,
  isAllowedIpcSender,
  isAllowedNavigationUrl,
  isSafeExternalUrl,
  parseAuthCallbackUrl,
  resolveAppUrl,
} = require('./security.cjs');

function loadConfigFile(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

const configJson = loadConfigFile(path.join(__dirname, 'config.json'));
const firebaseConfig = loadConfigFile(path.join(__dirname, '..', 'firebase-applet-config.json'));
const appTarget = resolveAppUrl(process.env.ELECTRON_APP_URL, configJson.appUrl);
const allowList = buildAllowedHosts(appTarget.origin, firebaseConfig.authDomain || '');
const offlinePagePath = path.join(__dirname, 'offline.html');

let mainWindow = null;
let pendingAuth = null; // { state: string, expiresAt: number }
let pendingCallbackResult = null;
let isShowingOfflinePage = false;

// Enforce single instance so Windows routes asetra:// deep links to the open window
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function registerCustomProtocol() {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(NATIVE_AUTH_PROTOCOL, process.execPath, [
      path.resolve(process.argv[1]),
    ]);
  } else {
    app.setAsDefaultProtocolClient(NATIVE_AUTH_PROTOCOL);
  }
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function openExternalSafely(rawUrl) {
  if (!isSafeExternalUrl(rawUrl)) return false;
  void shell.openExternal(rawUrl);
  return true;
}

function loadOfflinePage() {
  if (!mainWindow || mainWindow.isDestroyed() || isShowingOfflinePage) return;
  isShowingOfflinePage = true;
  void mainWindow.loadFile(offlinePagePath);
}

function loadLiveApp() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  isShowingOfflinePage = false;
  void mainWindow.loadURL(appTarget.url);
}

function handleAuthDeepLink(rawUrl) {
  const parsed = parseAuthCallbackUrl(rawUrl, {
    expectedState: pendingAuth ? pendingAuth.state : null,
    expiresAt: pendingAuth ? pendingAuth.expiresAt : undefined,
  });

  // Always clear pending state once a matching attempt resolves or expires
  if (!parsed.ok && parsed.error !== 'state_mismatch') {
    return;
  }

  pendingAuth = null;

  const payload = parsed.ok
    ? parsed
    : { ok: false, error: 'state_mismatch' };

  focusMainWindow();

  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !isShowingOfflinePage &&
    isAllowedIpcSender(mainWindow.webContents.getURL(), appTarget.origin)
  ) {
    mainWindow.webContents.send('asetra:auth:callback', payload);
  } else {
    pendingCallbackResult = payload;
  }
}

function registerIpcHandlers() {
  ipcMain.handle('asetra:wrapper-info', (event) => {
    const senderUrl = event.senderFrame?.url || '';
    const isOfflineSender = senderUrl.startsWith('file://') && senderUrl.endsWith('/offline.html');
    if (!isOfflineSender && !isAllowedIpcSender(senderUrl, appTarget.origin)) {
      throw new Error('Unauthorized IPC sender.');
    }
    return {
      appUrl: appTarget.url,
      appOrigin: appTarget.origin,
      isOffline: isShowingOfflinePage,
    };
  });

  ipcMain.handle('asetra:retry-connection', (event) => {
    const senderUrl = event.senderFrame?.url || '';
    const isOfflineSender =
      senderUrl.startsWith('file://') &&
      senderUrl.toLowerCase().endsWith('/offline.html');
    if (!isOfflineSender && !isAllowedIpcSender(senderUrl, appTarget.origin)) {
      throw new Error('Unauthorized IPC sender.');
    }
    loadLiveApp();
    return true;
  });

  ipcMain.handle('asetra:open-external', (event, rawUrl) => {
    if (!isAllowedIpcSender(event.senderFrame?.url || '', appTarget.origin)) {
      throw new Error('Unauthorized IPC sender.');
    }
    return openExternalSafely(rawUrl);
  });

  ipcMain.handle('asetra:auth:start-google', (event) => {
    if (!isAllowedIpcSender(event.senderFrame?.url || '', appTarget.origin)) {
      throw new Error('Unauthorized IPC sender.');
    }
    const state = createAuthState();
    pendingAuth = {
      state,
      expiresAt: Date.now() + AUTH_STATE_TTL_MS,
    };
    pendingCallbackResult = null;

    const browserAuthUrl = buildSystemBrowserAuthUrl(appTarget.origin, state);
    if (!openExternalSafely(browserAuthUrl)) {
      pendingAuth = null;
      throw new Error('Unable to open system browser for sign-in.');
    }
    return { started: true };
  });

  ipcMain.handle('asetra:auth:consume-pending', (event) => {
    if (!isAllowedIpcSender(event.senderFrame?.url || '', appTarget.origin)) {
      throw new Error('Unauthorized IPC sender.');
    }
    const result = pendingCallbackResult;
    pendingCallbackResult = null;
    return result;
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'ASETRA',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0F1E36',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  const wc = mainWindow.webContents;

  // Enforce strict navigation allow-list (app origin + Google/Firebase auth hosts only)
  wc.on('will-navigate', (event, targetUrl) => {
    if (isShowingOfflinePage && targetUrl.startsWith('file://') && targetUrl.toLowerCase().endsWith('/offline.html')) {
      return;
    }
    if (targetUrl.toLowerCase().startsWith(`${NATIVE_AUTH_PROTOCOL}://`)) {
      event.preventDefault();
      handleAuthDeepLink(targetUrl);
      return;
    }
    if (!isAllowedNavigationUrl(targetUrl, allowList)) {
      event.preventDefault();
      openExternalSafely(targetUrl);
    }
  });

  wc.on('will-redirect', (event, targetUrl) => {
    if (targetUrl.toLowerCase().startsWith(`${NATIVE_AUTH_PROTOCOL}://`)) {
      event.preventDefault();
      handleAuthDeepLink(targetUrl);
      return;
    }
    if (!isAllowedNavigationUrl(targetUrl, allowList)) {
      event.preventDefault();
      openExternalSafely(targetUrl);
    }
  });

  // Never spawn arbitrary child windows; send external links to the system browser
  wc.setWindowOpenHandler(({ url }) => {
    if (url.toLowerCase().startsWith(`${NATIVE_AUTH_PROTOCOL}://`)) {
      handleAuthDeepLink(url);
      return { action: 'deny' };
    }
    if (isAllowedNavigationUrl(url, allowList)) {
      return { action: 'deny' };
    }
    openExternalSafely(url);
    return { action: 'deny' };
  });

  wc.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    // Ignore aborted navigations (-3)
    if (errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith('file://')) return;
    loadOfflinePage();
  });

  wc.on('did-finish-load', () => {
    const currentUrl = wc.getURL();
    if (isAllowedIpcSender(currentUrl, appTarget.origin)) {
      isShowingOfflinePage = false;
      if (pendingCallbackResult) {
        const payload = pendingCallbackResult;
        pendingCallbackResult = null;
        wc.send('asetra:auth:callback', payload);
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  loadLiveApp();
}

app.on('second-instance', (_event, argv) => {
  focusMainWindow();
  const deepLink = findAuthCallbackInArgv(argv);
  if (deepLink) {
    handleAuthDeepLink(deepLink);
  }
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  handleAuthDeepLink(url);
});

app.whenReady().then(() => {
  registerCustomProtocol();
  registerIpcHandlers();
  createMainWindow();

  const initialDeepLink = findAuthCallbackInArgv(process.argv);
  if (initialDeepLink) {
    handleAuthDeepLink(initialDeepLink);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
