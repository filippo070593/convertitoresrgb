import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { creaServer } from '../src/server.js';
import { pngTintaUnita, conProfilo, profiloDi, PROFILI } from './helpers/png.js';

let cartella;
let cartellaTemp;
let server;
let indirizzo;
let fotoP3;

before(async () => {
  cartella = await mkdtemp(join(tmpdir(), 'srgb-server-'));
  cartellaTemp = await mkdtemp(join(tmpdir(), 'srgb-lavoro-'));
  const base = join(cartella, 'base.png');
  await writeFile(base, pngTintaUnita([200, 100, 50]));
  fotoP3 = await readFile(await conProfilo(base, PROFILI.p3, join(cartella, 'p3.png')));
  server = creaServer({ cartellaTemp });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  indirizzo = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((ok) => server.close(ok));
  await rm(cartella, { recursive: true, force: true });
  await rm(cartellaTemp, { recursive: true, force: true });
});

function converti(nome, corpo, { formato = 'originale', headers = {} } = {}) {
  const q = new URLSearchParams({ nome, formato });
  return fetch(`${indirizzo}/api/converti?${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', ...headers },
    body: corpo,
  });
}

// fetch non permette di cambiare Host né di mandare percorsi con "..".
function grezza({ metodo = 'GET', percorso, headers = {} }) {
  return new Promise((ok, ko) => {
    const r = request(`${indirizzo}${percorso}`, { method: metodo, headers }, (res) => {
      res.resume();
      res.on('end', () => ok(res.statusCode));
    });
    r.on('error', ko);
    r.end();
  });
}

test('POST /api/converti restituisce la foto in sRGB con il resoconto negli header', async () => {
  const risposta = await converti('vacanze à mare.png', fotoP3);

  assert.equal(risposta.status, 200);
  assert.equal(risposta.headers.get('content-type'), 'image/png');
  assert.equal(risposta.headers.get('x-azione'), 'convertita');
  assert.equal(decodeURIComponent(risposta.headers.get('x-profilo-originale')), 'Display P3');
  assert.equal(decodeURIComponent(risposta.headers.get('x-nome')), 'vacanze à mare.png');
  const uscita = join(cartella, 'risposta.png');
  await writeFile(uscita, Buffer.from(await risposta.arrayBuffer()));
  assert.match(await profiloDi(uscita), /sRGB/);
});

test('con formato=jpeg arriva un JPEG con estensione .jpg', async () => {
  const risposta = await converti('IMG_0001.png', fotoP3, { formato: 'jpeg' });

  assert.equal(risposta.status, 200);
  assert.equal(risposta.headers.get('content-type'), 'image/jpeg');
  assert.equal(decodeURIComponent(risposta.headers.get('x-nome')), 'IMG_0001.jpg');
  const dati = Buffer.from(await risposta.arrayBuffer());
  assert.deepEqual([...dati.subarray(0, 2)], [0xff, 0xd8]);
});

test('un file che non è un\'immagine dà 422 con il motivo', async () => {
  const risposta = await converti('nota.jpg', Buffer.from('ciao'));

  assert.equal(risposta.status, 422);
  assert.match((await risposta.json()).errore, /non è un'immagine/);
});

test('dopo le conversioni la cartella di lavoro resta vuota', async () => {
  await converti('a.png', fotoP3);
  await converti('b.jpg', Buffer.from('rotto'));

  assert.deepEqual(await readdir(cartellaTemp), []);
});

test('GET / serve la pagina', async () => {
  const risposta = await fetch(`${indirizzo}/`);

  assert.equal(risposta.status, 200);
  assert.match(risposta.headers.get('content-type'), /text\/html/);
  assert.match(await risposta.text(), /sRGB/);
});

test('i file fuori da public non si leggono', async () => {
  assert.equal(await grezza({ percorso: '/../src/converti.js' }), 404);
  assert.equal(await grezza({ percorso: '/%2e%2e/package.json' }), 404);
});

test('le richieste da altri siti vengono rifiutate', async () => {
  const altroSito = await converti('a.png', fotoP3, { headers: { origin: 'https://esempio.com' } });
  assert.equal(altroSito.status, 403);

  // DNS rebinding: un nome qualsiasi che punta a 127.0.0.1.
  const porta = server.address().port;
  assert.equal(await grezza({ percorso: '/', headers: { host: `esempio.com:${porta}` } }), 403);
});
