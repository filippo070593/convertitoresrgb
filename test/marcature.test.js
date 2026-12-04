// Marcatura sRGB dei file che escono dalla pagina: profilo nei JPEG, chunk sRGB
// nei PNG, EXIF copiati dall'originale.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { componiJpeg, estraiExif, exifSenzaRotazione } from '../docs/jpeg.js';
import { marcaSrgbPng } from '../docs/png.js';
import { profiloSrgb, NOME_SRGB } from '../docs/profili.js';
import { pngTintaUnita, primoPixel, profiloDi, conProfilo, PROFILI } from './helpers/png.js';
import { jpegConExif, corpoJpeg, orientamento } from './helpers/jpeg.js';

const run = promisify(execFile);
let cartella;
let base;

before(async () => {
  cartella = await mkdtemp(join(tmpdir(), 'srgb-marcature-'));
  base = join(cartella, 'base.png');
  await writeFile(base, pngTintaUnita([200, 100, 50], 8, 4));
});

after(() => rm(cartella, { recursive: true, force: true }));

test('un JPEG senza profilo riceve il profilo sRGB senza essere ricodificato', async () => {
  const ingresso = join(cartella, 'senza.jpg');
  await run('sips', ['-s', 'format', 'jpeg', base, '--out', ingresso]);
  const originale = await readFile(ingresso);
  const uscita = join(cartella, 'senza-marcato.jpg');

  await writeFile(uscita, componiJpeg(new Uint8Array(originale), { icc: profiloSrgb() }));

  assert.equal(await profiloDi(uscita), NOME_SRGB);
  assert.deepEqual(corpoJpeg(await readFile(uscita)), corpoJpeg(originale));
});

test('gli EXIF passano al JPEG nuovo con l\'orientamento azzerato', async () => {
  const p3 = await conProfilo(base, PROFILI.p3, join(cartella, 'p3.png'));
  const foto = await jpegConExif(p3, join(cartella, 'foto.jpg'), { orientamento: 6, artista: 'Filippo Prova' });
  const nuovo = join(cartella, 'nuovo.jpg');
  await run('sips', ['-s', 'format', 'jpeg', base, '--out', nuovo]); // come quello del canvas

  const exif = exifSenzaRotazione(estraiExif(new Uint8Array(await readFile(foto))));
  const uscita = join(cartella, 'nuovo-marcato.jpg');
  await writeFile(uscita, componiJpeg(new Uint8Array(await readFile(nuovo)), { icc: profiloSrgb(), exif }));

  const dati = await readFile(uscita);
  assert.equal(orientamento(await readFile(foto)), 6);
  assert.equal(orientamento(dati), 1);
  assert.ok(dati.includes('Filippo Prova'), 'manca il campo Artist');
  assert.equal(await profiloDi(uscita), NOME_SRGB);
});

test('senza EXIF nell\'originale non si aggiunge niente', () => {
  assert.equal(exifSenzaRotazione(estraiExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))), null);
});

test('un PNG riceve il chunk sRGB e i pixel restano uguali', async () => {
  const uscita = join(cartella, 'marcato.png');
  const p3 = await readFile(await conProfilo(base, PROFILI.p3, join(cartella, 'p3-png.png')));

  await writeFile(uscita, marcaSrgbPng(new Uint8Array(await readFile(base))));
  assert.equal(await profiloDi(uscita), NOME_SRGB);
  assert.deepEqual(primoPixel(await readFile(uscita)), [200, 100, 50]);

  // Un profilo già presente viene sostituito, non affiancato.
  await writeFile(uscita, marcaSrgbPng(new Uint8Array(p3)));
  assert.equal(await profiloDi(uscita), NOME_SRGB);
  assert.ok(!(await readFile(uscita)).includes('iCCP'), 'iCCP ancora presente');
});
