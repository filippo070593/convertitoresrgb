import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { convertiInSrgb } from '../src/converti.js';
import { pngTintaUnita, primoPixel, conProfilo, profiloDi, PROFILI } from './helpers/png.js';

const run = promisify(execFile);
let cartella;
let base;

// (200, 100, 50) in Display P3 vale (215, 93, 31) in sRGB: P3 → lineare →
// matrice P3→sRGB (D65) → curva sRGB.
const P3_IN = [200, 100, 50];
const P3_IN_SRGB = [215, 93, 31];

function vicino(reale, atteso, tolleranza = 2) {
  const ok = reale.every((v, i) => Math.abs(v - atteso[i]) <= tolleranza);
  assert.ok(ok, `pixel ${reale} invece di ${atteso}`);
}

before(async () => {
  cartella = await mkdtemp(join(tmpdir(), 'srgb-test-'));
  base = join(cartella, 'base.png');
  await writeFile(base, pngTintaUnita(P3_IN));
});

after(() => rm(cartella, { recursive: true, force: true }));

test('una foto in Display P3 viene convertita in sRGB, non solo rietichettata', async () => {
  const ingresso = await conProfilo(base, PROFILI.p3, join(cartella, 'p3.png'));
  const uscita = join(cartella, 'p3-out.png');

  const esito = await convertiInSrgb(ingresso, uscita);

  assert.equal(esito.azione, 'convertita');
  assert.equal(esito.profiloOriginale, 'Display P3');
  assert.equal(esito.formato, 'png');
  assert.match(await profiloDi(uscita), /sRGB/);
  vicino(primoPixel(await readFile(uscita)), P3_IN_SRGB);
});

test('una foto in Adobe RGB viene convertita in sRGB', async () => {
  const ingresso = await conProfilo(base, PROFILI.adobe, join(cartella, 'adobe.png'));
  const uscita = join(cartella, 'adobe-out.png');

  const esito = await convertiInSrgb(ingresso, uscita);

  assert.equal(esito.azione, 'convertita');
  assert.match(esito.profiloOriginale, /Adobe RGB/);
  assert.match(await profiloDi(uscita), /sRGB/);
  assert.notDeepEqual(primoPixel(await readFile(uscita)), P3_IN);
});

test('una foto già in sRGB resta identica, byte per byte', async () => {
  const ingresso = await conProfilo(base, PROFILI.srgb, join(cartella, 'srgb.png'));
  const uscita = join(cartella, 'srgb-out.png');

  const esito = await convertiInSrgb(ingresso, uscita);

  assert.equal(esito.azione, 'gia-srgb');
  assert.deepEqual(await readFile(uscita), await readFile(ingresso));
});

test('una foto senza profilo è trattata come sRGB: riceve il profilo, i colori non cambiano', async () => {
  const uscita = join(cartella, 'senza-out.png');

  const esito = await convertiInSrgb(base, uscita);

  assert.equal(esito.azione, 'senza-profilo');
  assert.equal(esito.profiloOriginale, null);
  assert.match(await profiloDi(uscita), /sRGB/);
  vicino(primoPixel(await readFile(uscita)), P3_IN, 0);
});

test('con formato jpeg l\'uscita è un JPEG in sRGB', async () => {
  const ingresso = await conProfilo(base, PROFILI.p3, join(cartella, 'p3-jpg.png'));
  const uscita = join(cartella, 'p3-out.jpg');

  const esito = await convertiInSrgb(ingresso, uscita, { formato: 'jpeg' });

  assert.equal(esito.formato, 'jpeg');
  const dati = await readFile(uscita);
  assert.deepEqual([...dati.subarray(0, 2)], [0xff, 0xd8]);
  assert.match(await profiloDi(uscita), /sRGB/);
});

test('un JPEG già in sRGB chiesto in jpeg resta identico', async () => {
  const ingresso = join(cartella, 'srgb.jpg');
  await run('sips', ['-e', PROFILI.srgb, '-s', 'format', 'jpeg', base, '--out', ingresso]);
  const uscita = join(cartella, 'srgb-out.jpg');

  const esito = await convertiInSrgb(ingresso, uscita, { formato: 'jpeg' });

  assert.equal(esito.azione, 'gia-srgb');
  assert.deepEqual(await readFile(uscita), await readFile(ingresso));
});

test('un file che non è un\'immagine dà un errore chiaro', async () => {
  const finta = join(cartella, 'finta.jpg');
  await writeFile(finta, 'non sono una foto');

  await assert.rejects(convertiInSrgb(finta, join(cartella, 'finta-out.jpg')), /non è un'immagine/);
});
