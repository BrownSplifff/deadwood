// Zero-dependency static server:  node serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2]) || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

types['.wasm'] = 'application/wasm';
types['.wav'] = 'audio/wav';
types['.mp3'] = 'audio/mpeg';
types['.webp'] = 'image/webp';
types['.glb'] = 'model/gltf-binary';
http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); }
  catch { res.writeHead(400).end(); return; }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(root, p));
  const relative = path.relative(root,file).split(path.sep).join('/');
  if (!/^(?:index\.html|style\.css|(?:js|lib)\/[\w.-]+\.js|lib\/(?:paint\/(?:sky|wasteland|moon|impasto)\.webp|ost\/[a-z-]+\.mp3|models\/\w+\.glb|hand\.task|vision_wasm_module_internal\.wasm|panic-[0-5]\.wav))$/.test(relative)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(port, () => {
  const url = `http://localhost:${port}/`;
  console.log(`DEADWOOD running at ${url}  (Ctrl+C to stop)`);
  const open = process.platform === 'win32' ? `start "" ${url}` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`;
  if (!process.env.NO_OPEN) exec(open);
});
