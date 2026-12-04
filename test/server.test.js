// Server locale: serve solo la cartella docs, la stessa pubblicata su GitHub Pages.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { creaServer } from '../src/server.js';

let server;
let indirizzo;

before(async () => {
  server = creaServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  indirizzo = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((ok) => server.close(ok)));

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

test('GET / serve la pagina e i moduli con il tipo giusto', async () => {
  const pagina = await fetch(`${indirizzo}/`);
  assert.equal(pagina.status, 200);
  assert.match(pagina.headers.get('content-type'), /text\/html/);
  assert.match(await pagina.text(), /sRGB/);

  const modulo = await fetch(`${indirizzo}/converti.js`);
  assert.equal(modulo.status, 200);
  assert.match(modulo.headers.get('content-type'), /text\/javascript/);
});

test('la pagina usa percorsi relativi, così funziona anche sotto /convertitoresrgb/ di GitHub Pages', async () => {
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8');

  assert.deepEqual(html.match(/(?:src|href)="\/[^"]*"/g), null);
});

test('i file fuori da docs non si leggono', async () => {
  assert.equal(await grezza({ percorso: '/../src/server.js' }), 404);
  assert.equal(await grezza({ percorso: '/%2e%2e/package.json' }), 404);
});

test('le richieste da nomi diversi da localhost vengono rifiutate', async () => {
  // DNS rebinding: un nome qualsiasi che punta a 127.0.0.1.
  const porta = server.address().port;
  assert.equal(await grezza({ percorso: '/', headers: { host: `esempio.com:${porta}` } }), 403);
});

test('si risponde solo a GET', async () => {
  assert.equal((await fetch(`${indirizzo}/`, { method: 'POST' })).status, 405);
});
