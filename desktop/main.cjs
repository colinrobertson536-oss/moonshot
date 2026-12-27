'use strict';
const { app, BrowserWindow, Menu, ipcMain, session, safeStorage, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { request, roomRequest, scoreRequest } = require('./odds-bridge.cjs');
const { providerKeyStore, registerProviderKey } = require('./provider-key.cjs');

const file = path.resolve(__dirname, '..', 'dist', 'Moonshot.html');
const localURL = pathToFileURL(file).href;
const smoke = process.argv.includes('--moonshot-smoke');
// A shortcut can pass --tracker, or an installer can set the same mode
// with a fixed, data-free flag while it starts the upgraded app.
const trackerOnly = !smoke && (process.argv.includes('--tracker') ||
  require('node:fs').existsSync(path.join(__dirname, '..', 'tracker-only.flag')));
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
  const target = trackerOnly ? 'tracker' : !smoke && process.argv.includes('--strategies') ? 'strategies' : '';
  const loaded = target ? main.loadFile(file,{hash:target}) : main.loadFile(file);
  if (smoke) {
    // CI tests the release executable in an isolated temporary profile.
    // No command source, file path or URL is supplied by the caller.
    setTimeout(() => app.exit(2), 30000);
    loaded.then(async () => {
      for (let n = 0; n < 120; n++) {
        const ready = await main.webContents.executeJavaScript(
          "typeof window.moonFetch === 'function' && typeof window.require === 'undefined' && " +
          "typeof window.moonRoom === 'function' && typeof window.moonScores === 'function' && " +
          "['load','save','clear'].every(op => typeof window.moonKey?.[op] === 'function') && " +
          "typeof window.Peer === 'function' && typeof window.MoonRooms.create === 'function' && " +
          "typeof window.RoomCodec.derive === 'function' && Boolean(document.getElementById('room')) && " +
          "Boolean(document.querySelector('#board .draft-connect:not([hidden]) [data-action=data]')) && " +
          "!document.querySelector('#ranks .rank, .draft-game')"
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
  function allowLocalApp(event) {
    const frame = event.senderFrame;
    if (!main || !frame || event.sender !== main.webContents ||
        frame !== main.webContents.mainFrame || !isApp(frame.url)) {
      throw new Error('Unknown request source.');
    }
  }
  ipcMain.handle('odds:get', (event, url, key) => {
    allowLocalApp(event);
    return request(url, key);
  });
  ipcMain.handle('scores:get', (event, sportKey, date) => {
    allowLocalApp(event);
    return scoreRequest(sportKey, date);
  });
  ipcMain.handle('logos:get', (event, urls) => {
    allowLocalApp(event);
    return require('./logos.cjs').logos(app.getPath('userData'), urls);
  });
  ipcMain.handle('bookLogos:get', (event, names) => {
    allowLocalApp(event);
    return require('./book-logos.cjs').bookLogos(app.getPath('userData'), names);
  });
  ipcMain.handle('whales:get', (event, force) => {
    allowLocalApp(event);
    return require('./whale-news.cjs').whaleNews(fetch, Date.now(), force === true);
  });
  ipcMain.handle('whales:open', (event, url) => {
    allowLocalApp(event);
    if (!require('./whale-news.cjs').canOpen(url)) throw new Error('Unknown story link.');
    return shell.openExternal(url);
  });
  ipcMain.handle('archive:comparison', (event, text) => {
    allowLocalApp(event);
    return require('./archive.cjs').backup(app.getPath('downloads'),text);
  });
  ipcMain.handle('paper:brief', (event, summary) => {
    allowLocalApp(event);
    if (!smoke) require('./brief.cjs').publish(app.getPath('userData'), summary);
  });
  ipcMain.handle('room:request', (event, payload) => {
    allowLocalApp(event);
    return roomRequest(payload);
  });
  registerProviderKey(ipcMain, allowLocalApp, providerKeyStore({
    profile: app.getPath('userData'), safeStorage
  }));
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
