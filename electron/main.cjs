const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, globalShortcut, nativeImage } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');

let mainWindow = null;
let tray = null;
let serverProcess = null;
let isQuitting = false;
let desktopSettings = {
  minimizeToTray: true,
  autoStartWindows: false,
  backgroundConnections: true,
  hardwareAcceleration: true,
  ramLimitMb: 512,
  lowResourceMode: false,
  shortcuts: {
    quickSearch: 'CommandOrControl+K',
    toggleMute: 'CommandOrControl+Shift+M',
  },
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function startBackendServer() {
  const serverUrl = process.env.NEXO_SERVER_URL;
  if (serverUrl) return serverUrl;

  const isPackaged = app.isPackaged;
  const rootDir = isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
  serverProcess = spawn(process.execPath, [path.join(rootDir, 'server.ts')], {
    cwd: rootDir,
    env: { ...process.env, NODE_ENV: 'production', PORT: '3000', ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'ignore',
  });
  return 'http://127.0.0.1:3000';
}

function createWindow(targetUrl) {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: 'Nexo',
    backgroundColor: '#0B0F17',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(targetUrl);

  mainWindow.on('close', (event) => {
    if (!isQuitting && desktopSettings.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const iconPath = path.resolve(__dirname, '..', 'src', 'assets', 'images', 'nexo_brand_mark_1796740171114.jpg');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Abrir Nexo',
      click: () => {
        mainWindow?.show();
        mainWindow?.focus();
      },
    },
    { type: 'separator' },
    {
      label: 'Salir completamente',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setToolTip('Nexo — Comunicación en segundo plano');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

app.whenReady().then(() => {
  const url = startBackendServer();
  createWindow(url);
  createTray();

  ipcMain.handle('nexo:apply-settings', (_ev, next) => {
    desktopSettings = { ...desktopSettings, ...next };
    app.setLoginItemSettings({ openAtLogin: Boolean(desktopSettings.autoStartWindows) });
    return { ok: true };
  });

  ipcMain.on('nexo:notify', (_ev, { title, body }) => {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  });

  ipcMain.handle('nexo:metrics', () => {
    const mem = process.memoryUsage();
    return {
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      platform: `Windows (${process.arch})`,
    };
  });

  ipcMain.on('nexo:minimize-to-tray', () => {
    mainWindow?.hide();
  });

  globalShortcut.register('CommandOrControl+Shift+N', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
});
