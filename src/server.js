// Server locale per provare la pagina: serve solo la cartella docs, la stessa
// che GitHub Pages pubblica. La conversione avviene nel browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PAGINA = fileURLToPath(new URL('../docs/', import.meta.url));
const TIPI = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const HOST_LOCALI = new Set(['127.0.0.1', 'localhost', '[::1]']);

function rispondi(res, stato, testo) {
  res.writeHead(stato, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(testo);
}

// Niente nomi a dominio che puntano a 127.0.0.1 (DNS rebinding).
function hostLocale(req) {
  return HOST_LOCALI.has((req.headers.host ?? '').replace(/:\d+$/, ''));
}

async function serviFile(res, percorso) {
  try {
    const relativo = percorso === '/' ? 'index.html' : decodeURIComponent(percorso).replace(/^\/+/, '');
    const file = resolve(PAGINA, relativo);
    if (!file.startsWith(PAGINA)) throw new Error('fuori da docs');
    const dati = await readFile(file);
    res.writeHead(200, { 'content-type': TIPI[extname(file)] ?? 'application/octet-stream' });
    res.end(dati);
  } catch {
    rispondi(res, 404, 'Non trovato');
  }
}

export function creaServer() {
  return createServer((req, res) => {
    if (!hostLocale(req)) return rispondi(res, 403, 'Richiesta non locale');
    if (req.method !== 'GET') return rispondi(res, 405, 'Usa GET');
    return serviFile(res, new URL(req.url, 'http://localhost').pathname);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const porta = Number(process.env.PORT) || 4173;
  creaServer().listen(porta, '127.0.0.1', () => {
    console.log(`Convertitore sRGB pronto: http://localhost:${porta}`);
  });
}
