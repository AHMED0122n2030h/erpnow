/* ERPNOW Desktop — main process.
   - identity comes from a local branding profile (userData/branding.json)
   - the renderer is served from a loopback server so the normal web APIs
     (service worker, fetch, IndexedDB) work with no internet at all
   - the same loopback server is the offline sync hub for this machine */
const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

const RENDERER = path.join(__dirname, 'renderer');
const DEFAULTS = path.join(__dirname, 'branding.default.json');

let brandPath, dataPath, branding, win, server, port = 0, sharedDir = '';

// One store per machine, not per Windows user: ProgramData is shared by every
// account on the PC, so user A's edits are there when user B opens the app, with
// the network cable out. Falls back to the per-user folder if it is not writable.
function resolveSharedDir() {
  if (process.env.ERPNOW_SHARED_DIR) {
    fs.mkdirSync(process.env.ERPNOW_SHARED_DIR, { recursive: true });
    return process.env.ERPNOW_SHARED_DIR;
  }
  if (process.platform === 'win32') {
    const base = process.env.ProgramData || 'C:\\ProgramData';
    const dir = path.join(base, 'ERPNOW');
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch (e) { /* fall through */ }
  }
  return app.getPath('userData');
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon'
};

function loadBranding() {
  try { return JSON.parse(fs.readFileSync(brandPath, 'utf8')); }
  catch (e) {
    const d = JSON.parse(fs.readFileSync(DEFAULTS, 'utf8'));
    fs.writeFileSync(brandPath, JSON.stringify(d, null, 2));
    return d;
  }
}
function saveBranding(b) {
  branding = b;
  fs.writeFileSync(brandPath, JSON.stringify(b, null, 2));
  if (win) win.setTitle(b.appName || 'ERPNOW');
  return b;
}

/* ---------- offline hub: same merge rules as the relay ---------- */
function hubRead() {
  try { return JSON.parse(fs.readFileSync(dataPath, 'utf8')); }
  catch (e) { return { records: {}, sv: 0, log: [] }; }
}
function hubWrite(s) { fs.writeFileSync(dataPath, JSON.stringify(s)); }

function handleApi(req, res, url) {
  const json = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  const store = hubRead();
  if (url.pathname === '/api/push' && req.method === 'POST') {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 8e6) req.destroy(); });
    req.on('end', () => {
      let body; try { body = JSON.parse(raw); } catch (e) { return json(400, { error: 'bad json' }); }
      let applied = 0, skipped = 0;
      for (const r of body.records || []) {
        const k = r.col + '/' + r.id, cur = store.records[k], rev = Number(r.rev) || 0;
        if (cur && rev < (cur.rev || 0)) { skipped++; continue; }
        if (cur && rev === (cur.rev || 0) && cur.device === body.device) { skipped++; continue; }
        store.sv += 1;
        store.records[k] = { col: r.col, id: r.id, rev, u: r.u, sv: store.sv, deleted: r.deleted ? 1 : 0, data: r.data, device: body.device, at: new Date().toISOString() };
        applied++;
      }
      store.log.push({ t: new Date().toISOString(), kind: 'push', device: body.device, applied, skipped });
      if (store.log.length > 200) store.log = store.log.slice(-200);
      hubWrite(store);
      json(200, { applied, skipped, sv: store.sv, total: Object.keys(store.records).length });
    });
    return true;
  }
  if (url.pathname === '/api/pull') {
    const since = Number(url.searchParams.get('since') || 0);
    const device = url.searchParams.get('device') || '';
    const records = Object.values(store.records).filter(r => r.sv > since && r.device !== device);
    json(200, { records, sv: store.sv });
    return true;
  }
  if (url.pathname === '/api/health') { json(200, { ok: true, records: Object.keys(store.records).length, sv: store.sv }); return true; }
  return false;
}

function startServer() {
  return new Promise(resolve => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) {
        if (handleApi(req, res, url)) return;
        res.writeHead(404); return res.end('no api');
      }
      let p = decodeURIComponent(url.pathname);
      if (p === '/') p = '/index.html';
      const file = path.join(RENDERER, p);
      if (!file.startsWith(RENDERER)) { res.writeHead(403); return res.end('forbidden'); }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(buf);
      });
    });
    // 0.0.0.0 so another PC on the same LAN can use this machine as its hub.
    // The app itself always talks to 127.0.0.1, so it works with no network at all.
    // loopback only: nothing is exposed to any network, not even the local one.
    server.listen(0, '127.0.0.1', () => { port = server.address().port; resolve(port); });
  });
}

async function createWindow() {
  await startServer();
  win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 1024, minHeight: 700,
    title: branding.appName || 'ERPNOW',
    backgroundColor: (branding.colors && branding.colors.bg) || '#f6f4f2',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadURL('http://127.0.0.1:' + port + '/index.html');
}

app.on('window-all-closed', () => { if (server) server.close(); app.quit(); });

app.whenReady().then(async () => {
  sharedDir = resolveSharedDir();
  brandPath = path.join(sharedDir, 'branding.json');
  dataPath = path.join(sharedDir, 'hub.json');
  branding = loadBranding();
  app.setName(branding.appName || 'ERPNOW');
  Menu.setApplicationMenu(null);

  ipcMain.handle('branding:get', () => branding);
  ipcMain.handle('branding:save', (_e, b) => saveBranding(b));
  ipcMain.handle('branding:export', async () => {
    const r = await dialog.showSaveDialog(win, {
      title: 'تصدير ملف الهوية',
      defaultPath: (branding.appName || 'erpnow') + '-branding.json',
      filters: [{ name: 'Branding profile', extensions: ['json'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.writeFileSync(r.filePath, JSON.stringify(branding, null, 2));
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('branding:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'استيراد ملف هوية',
      properties: ['openFile'],
      filters: [{ name: 'Branding profile', extensions: ['json'] }]
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try {
      const b = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
      if (!b.appName || !b.colors) return { ok: false, error: 'ملف غير صالح' };
      saveBranding(b);
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
  ipcMain.handle('app:relaunch', () => { app.relaunch(); app.exit(0); });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
    platform: process.platform, arch: process.arch, sharedDir, brandingPath: brandPath, hubPort: port,
    hubUrl: 'http://127.0.0.1:' + port
  }));

  await createWindow();
});
