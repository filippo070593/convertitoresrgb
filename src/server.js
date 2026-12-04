import { createServer } from 'node:http';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertiInSrgb } from './converti.js';

const PUBBLICA = fileURLToPath(new URL('../public/', import.meta.url));
const TIPI_STATICI = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const MIME = { jpeg: 'image/jpeg', png: 'image/png', tiff: 'image/tiff', heic: 'image/heic' };
const ESTENSIONI = {
  jpeg: ['.jpg', '.jpeg', '.jpe'],
  png: ['.png'],
  tiff: ['.tif', '.tiff'],
  heic: ['.heic', '.heif'],
};
const HOST_LOCALI = new Set(['127.0.0.1', 'localhost', '[::1]']);

function pulisciNome(nome) {
  const pulito = (nome ?? '').split(/[/\\]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return pulito || 'foto';
}

function estensioneSicura(nome) {
  const ext = extname(nome).toLowerCase();
  return /^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '';
}

// Tiene il nome della foto; cambia l'estensione solo se cambia il formato.
function nomeUscita(nome, formato) {
  const ext = extname(nome);
  if (ESTENSIONI[formato].includes(ext.toLowerCase())) return nome;
  return nome.slice(0, nome.length - ext.length) + ESTENSIONI[formato][0];
}

// Il server ascolta solo in locale: niente richieste da altri siti né da
// nomi a dominio che puntano a 127.0.0.1 (DNS rebinding).
function richiestaLocale(req) {
  const host = req.headers.host ?? '';
  if (!HOST_LOCALI.has(host.replace(/:\d+$/, ''))) return false;
  const origine = req.headers.origin;
  return !origine || origine === `http://${host}`;
}

function rispondiJson(res, stato, corpo) {
  res.writeHead(stato, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(corpo));
}

async function converti(req, res, url, cartellaTemp) {
  const nome = pulisciNome(url.searchParams.get('nome'));
  const formato = url.searchParams.get('formato') === 'jpeg' ? 'jpeg' : 'originale';
  const lavoro = await mkdtemp(join(cartellaTemp, 'srgb-'));
  let esito, dati;
  try {
    const ext = estensioneSicura(nome);
    const ingresso = join(lavoro, `ingresso${ext}`);
    const uscita = join(lavoro, `uscita${formato === 'jpeg' ? '.jpg' : ext}`);
    await pipeline(req, createWriteStream(ingresso));
    esito = await convertiInSrgb(ingresso, uscita, { formato });
    dati = await readFile(uscita);
  } catch (errore) {
    esito = { errore };
  } finally {
    // Prima si pulisce, poi si risponde: a risposta arrivata non resta niente.
    await rm(lavoro, { recursive: true, force: true });
  }
  if (esito.errore) return rispondiJson(res, 422, { errore: esito.errore.message });

  const nomeFinale = nomeUscita(nome, esito.formato);
  res.writeHead(200, {
    'content-type': MIME[esito.formato],
    'content-length': dati.length,
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nomeFinale)}`,
    'x-nome': encodeURIComponent(nomeFinale),
    'x-azione': esito.azione,
    'x-profilo-originale': encodeURIComponent(esito.profiloOriginale ?? ''),
  });
  res.end(dati);
}

async function serviStatico(res, percorso) {
  try {
    const relativo = percorso === '/' ? 'index.html' : decodeURIComponent(percorso).replace(/^\/+/, '');
    const file = resolve(PUBBLICA, relativo);
    if (!file.startsWith(PUBBLICA)) throw new Error('fuori da public');
    const dati = await readFile(file);
    res.writeHead(200, { 'content-type': TIPI_STATICI[extname(file)] ?? 'application/octet-stream' });
    res.end(dati);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Non trovato');
  }
}

export function creaServer({ cartellaTemp = tmpdir() } = {}) {
  return createServer(async (req, res) => {
    if (!richiestaLocale(req)) {
      rispondiJson(res, 403, { errore: 'Richiesta non locale' });
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/converti') {
      if (req.method !== 'POST') return rispondiJson(res, 405, { errore: 'Usa POST' });
      return converti(req, res, url, cartellaTemp);
    }
    if (req.method !== 'GET') return rispondiJson(res, 405, { errore: 'Usa GET' });
    return serviStatico(res, url.pathname);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.platform !== 'darwin') {
    console.error('Serve macOS: la conversione usa sips.');
    process.exit(1);
  }
  const porta = Number(process.env.PORT) || 4173;
  creaServer().listen(porta, '127.0.0.1', () => {
    console.log(`Convertitore sRGB pronto: http://localhost:${porta}`);
  });
}
