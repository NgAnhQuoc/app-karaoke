const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, session, webFrameMain, shell } = require('electron');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');

if (app.isPackaged) process.env.KARAOKE_DATA_DIR = app.getPath('userData');

const { startServer, PORT } = require('../server');
const { checkForUpdates } = require('./updater');

const APP_ICON = path.join(__dirname, '..', 'public', 'icon-512.png');
const MAC_DOCK_ICON = path.join(__dirname, '..', 'public', 'icon-macos.png');
const YOUTUBE_PRELOAD = path.join(__dirname, 'youtube-preload.js');
const WINDOW_PRELOAD = path.join(__dirname, 'window-preload.js');
const AD_SKIPPER_SOURCE = fs.readFileSync(path.join(__dirname, 'ad-skipper.js'), 'utf8');
const YOUTUBE_FRAME_PATTERN = /^https:\/\/(www\.)?(youtube\.com|youtube-nocookie\.com)\/embed\//;

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

async function ensureServer() {
  try {
    await startServer();
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    console.log(`Server đã chạy sẵn ở cổng ${PORT}, dùng lại server đó`);
  }
}

async function enableAdBlocker() {
  const cacheFile = path.join(app.getPath('userData'), 'adblocker-engine.bin');
  try {
    const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cacheFile,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
    blocker.enableBlockingInSession(session.defaultSession);
    console.log('Đã bật chặn quảng cáo');
  } catch (error) {
    console.warn('Không tải được bộ lọc quảng cáo, vẫn dùng trình tự bỏ qua quảng cáo:', error.message);
  }
}

function injectAdSkipper(frame) {
  if (!frame || !YOUTUBE_FRAME_PATTERN.test(frame.url)) return;
  frame.executeJavaScript(AD_SKIPPER_SOURCE).catch(() => {});
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1400,
    height: 860,
    backgroundColor: '#0d0b1a',
    title: 'Karaoke',
    icon: APP_ICON,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, nodeIntegrationInSubFrames: true, backgroundThrottling: false, preload: WINDOW_PRELOAD },
  });

  window.webContents.on('did-frame-finish-load', (event, isMainFrame, frameProcessId, frameRoutingId) => {
    if (isMainFrame) return;
    injectAdSkipper(webFrameMain.fromId(frameProcessId, frameRoutingId));
  });

  window.webContents.on('frame-created', (event, { frame }) => {
    frame?.once('dom-ready', () => injectAdSkipper(frame));
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  window.on('enter-full-screen', () => {
    window.setMenuBarVisibility(false);
    window.webContents.send('karaoke:fullscreen-changed', true);
  });
  window.on('leave-full-screen', () => window.webContents.send('karaoke:fullscreen-changed', false));
  window.loadURL(`http://localhost:${PORT}/?autostart`);
  return window;
}

ipcMain.on('karaoke:set-fullscreen', (event, isFullscreen) => {
  BrowserWindow.fromWebContents(event.sender)?.setFullScreen(Boolean(isFullscreen));
});

app.whenReady().then(async () => {
  if (process.platform === 'darwin') app.dock.setIcon(MAC_DOCK_ICON);
  session.defaultSession.registerPreloadScript({ type: 'frame', filePath: YOUTUBE_PRELOAD });
  await ensureServer();
  await enableAdBlocker();
  checkForUpdates(createWindow());
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
