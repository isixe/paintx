/* eslint-disable @typescript-eslint/no-require-imports -- Electron main process is CommonJS */
const { app, BrowserWindow, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const DIST_DIR = path.join(__dirname, '..', 'dist');

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json; charset=utf-8'],
  ['.onnx', 'application/octet-stream'],
]);

/** Route paths to their built HTML files (Astro static output). */
function resolvePageFile(pathname) {
  const routes = new Map([
    ['/', 'index.html'],
    ['/settings', path.join('settings', 'index.html')],
  ]);
  const page = routes.get(pathname);
  if (!page) return null;
  const filePath = path.join(DIST_DIR, page);
  return filePath.startsWith(DIST_DIR) && fs.existsSync(filePath) ? filePath : null;
}

/** Resolve an asset request inside dist/, rejecting anything that escapes it. */
function resolveAssetFile(pathname) {
  const filePath = path.join(DIST_DIR, decodeURIComponent(pathname));
  if (!filePath.startsWith(DIST_DIR)) return null;
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return null;
  return filePath;
}

function createServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const pathname = url.pathname;

      // COOP/COEP keep the renderer cross-origin isolated so onnxruntime-web
      // can use SharedArrayBuffer and multi-threaded WASM.
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');

      const pageFile = resolvePageFile(pathname);
      const assetFile = pageFile ?? resolveAssetFile(pathname);
      if (!assetFile) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(assetFile).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES.get(ext) ?? 'application/octet-stream' });
      fs.createReadStream(assetFile).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function createWindow() {
  const { server, url } = await createServer();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    autoHideMenuBar: true,
    icon: path.join(DIST_DIR, 'favicon.ico'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  win.on('closed', () => server.close());
  // Open external links (e.g. the GitHub repository) in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  await win.loadURL(url);
}

app.whenReady().then(() => {
  void createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
