'use strict';
const { app, BrowserWindow, Menu, ipcMain, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { request } = require('./odds-bridge.cjs');

const file = path.resolve(__dirname, '..', 'dist', 'Moonshot.html');
const localURL = pathToFileURL(file).href;
const smoke = process.argv.includes('--moonshot-smoke');
let main;

function isApp(url) {
  return typeof url === 'string' && url.split('#', 1)[0] === localURL;
}

function openWindow() {
  main = new BrowserWindow({
    title: 'Moonshot', width: 1360, height: 920, minWidth: 720, minHeight: 540,
    backgroundColor: '#101214', show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), sandbox: true,
      contextIsolation: true, nodeIntegration: false, webSecurity: true,
      webviewTag: false, navigateOnDragDrop: false, devTools: !app.isPackaged
    }
  });
  main.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  main.webContents.on('will-navigate', event => event.preventDefault());
  main.webContents.on('will-frame-navigate', event => event.preventDefault());
  main.webContents.on('will-attach-webview', event => event.preventDefault());
  if (!smoke) main.once('ready-to-show', () => main?.show());
  main.on('closed', () => { main = null; });
  const loaded = main.loadFile(file);
  if (smoke) {
    // CI tests the release executable in an isolated temporary profile.
    // No command source, file path or URL is supplied by the caller.
    setTimeout(() => app.exit(2), 30000);
    loaded.then(async () => {
      for (let n = 0; n < 120; n++) {
        const ready = await main.webContents.executeJavaScript(
          "typeof window.moonFetch === 'function' && typeof window.require === 'undefined' && " +
          "typeof window.Peer === 'function' && typeof window.MoonRooms.create === 'function' && " +
          "typeof window.RoomCodec.derive === 'function' && Boolean(document.getElementById('room')) && " +
          "Boolean(document.querySelector('#ranks .rank[aria-pressed=true]'))"
        );
        if (ready) return app.exit(0);
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      app.exit(3);
    }).catch(() => app.exit(4));
  }
}

app.setName('Moonshot');
app.enableSandbox();
app.whenReady().then(() => {
  const local = session.defaultSession;
  const canWrite = (contents, permission) => contents === main?.webContents &&
    isApp(contents?.getURL()) && permission === 'clipboard-sanitized-write';
  local.setPermissionRequestHandler((contents, permission, answer) => answer(canWrite(contents, permission)));
  local.setPermissionCheckHandler(canWrite);
  local.webRequest.onBeforeRequest((details, answer) => {
    const signaling = details.resourceType === 'webSocket' &&
      details.url.startsWith('wss://0.peerjs.com/peerjs?') &&
      (details.webContentsId == null || details.webContentsId === main?.webContents.id);
    const allowed = isApp(details.url) || /^(blob:|data:)/.test(details.url) || signaling;
    answer({ cancel: !allowed });
  });
  local.on('will-download', (event, item, contents) => {
    if (contents !== main?.webContents || !isApp(contents.getURL()) ||
        !item.getURL().startsWith('blob:') || !/\.(csv|json|txt)$/i.test(item.getFilename())) {
      event.preventDefault();
    }
  });
  ipcMain.handle('odds:get', (event, url, key) => {
    const frame = event.senderFrame;
    if (!main || !frame || event.sender !== main.webContents ||
        frame !== main.webContents.mainFrame || !isApp(frame.url)) {
      throw new Error('Unknown request source.');
    }
    return request(url, key);
  });
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' }
  ]) : null);
  openWindow();
  app.on('activate', () => { if (!main) openWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
