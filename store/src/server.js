// Static server for the store screenshots (used by ../render.ps1).
//   /ext/...   -> the real extension files (popup.html gets mock.js injected)
//   /...       -> this folder (frames, mock)
const http = require('http');
const fs = require('fs');
const path = require('path');

const EXT = path.resolve(__dirname, '..', '..'); // extension root
const HERE = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let file = url.pathname.startsWith('/ext/')
    ? path.join(EXT, decodeURIComponent(url.pathname.slice(5)))
    : path.join(HERE, decodeURIComponent(url.pathname.slice(1)) || 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    let body = buf;
    if (file === path.join(EXT, 'popup.html')) {
      body = buf.toString('utf8').replace('<script type="module" src="popup.js">', '<script src="/mock.js"></script><script type="module" src="popup.js">');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  });
}).listen(8765, '127.0.0.1', () => console.log('http://127.0.0.1:8765/'));
