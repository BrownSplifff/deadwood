import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const endpoint = process.env.NEXT_PUBLIC_MULTIPLAYER_SERVER_URL ||
  (process.env.VERCEL_ENV === 'production' ? 'wss://deadwood-production.up.railway.app' : '');
if (endpoint) {
  const url = new URL(endpoint);
  if (
    url.protocol !== 'wss:' ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error('Use a public wss:// endpoint without credentials or query parameters');
}
await mkdir('dist/site', { recursive: true });
for (const name of ['style.css', 'lib', 'js']) await cp(name, 'dist/site/' + name, { recursive: true });
const html = await readFile('index.html', 'utf8');
const config = JSON.stringify(endpoint).replaceAll('<', '\\u003c');
await writeFile(
  'dist/site/index.html',
  html.replace('<head>', '<head>\n<script>window.DEADWOOD_SERVER_URL=' + config + ';</script>'),
);
