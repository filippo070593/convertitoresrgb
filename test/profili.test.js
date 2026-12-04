import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { leggiProfilo, profiloSrgb, descrizioneIcc, NOME_SRGB } from '../docs/profili.js';
import { pngTintaUnita, primoPixel, conProfilo, PROFILI } from './helpers/png.js';

const run = promisify(execFile);
let cartella;
let base;

before(async () => {
  cartella = await mkdtemp(join(tmpdir(), 'srgb-profili-'));
  base = join(cartella, 'base.png');
  await writeFile(base, pngTintaUnita([200, 100, 50]));
});

after(() => rm(cartella, { recursive: true, force: true }));

async function leggi(file) {
  return leggiProfilo(new Uint8Array(await readFile(file)));
}

async function converti(argomenti, nome) {
  const uscita = join(cartella, nome);
  await run('sips', [...argomenti, base, '--out', uscita]);
  return uscita;
}

test('legge il profilo di un JPEG', async () => {
  const p3 = await converti(['-e', PROFILI.p3, '-s', 'format', 'jpeg'], 'p3.jpg');
  const adobe = await converti(['-e', PROFILI.adobe, '-s', 'format', 'jpeg'], 'adobe.jpg');

  assert.deepEqual(await leggi(p3), { formato: 'jpeg', profilo: 'Display P3' });
  assert.match((await leggi(adobe)).profilo, /Adobe RGB/);
});

test('legge il profilo di un PNG, dal chunk iCCP o dal chunk sRGB', async () => {
  const p3 = await conProfilo(base, PROFILI.p3, join(cartella, 'p3.png'));
  const srgb = await conProfilo(base, PROFILI.srgb, join(cartella, 'srgb.png'));

  assert.deepEqual(await leggi(p3), { formato: 'png', profilo: 'Display P3' });
  assert.match((await leggi(srgb)).profilo, /sRGB/);
  assert.deepEqual(await leggi(base), { formato: 'png', profilo: null });
});

test('nei PNG il chunk cICP vale più di iCCP, come vuole la specifica', async () => {
  // sips scrive l'Adobe RGB solo in iCCP; dopo ci va un cICP con primari
  // Display P3 (12) e curva sRGB (13).
  const png = new Uint8Array(await readFile(await conProfilo(base, PROFILI.adobe, join(cartella, 'cicp.png'))));
  const { chunkPng } = await import('../docs/png.js');
  const iccp = chunkPng(png).find((c) => c.tipo === 'iCCP');
  const cicp = Buffer.from([0, 0, 0, 4, ...Buffer.from('cICP'), 12, 13, 0, 1, 0, 0, 0, 0]);
  const conCicp = Buffer.concat([png.subarray(0, iccp.fine), cicp, png.subarray(iccp.fine)]);

  assert.equal((await leggiProfilo(new Uint8Array(conCicp))).profilo, 'Display P3');
});

test('legge il profilo di un HEIC', async () => {
  const heic = await converti(['-e', PROFILI.p3, '-s', 'format', 'heic'], 'p3.heic');

  assert.deepEqual(await leggi(heic), { formato: 'heic', profilo: 'Display P3' });
});

test('un formato che non sa leggere ha profilo sconosciuto, non assente', async () => {
  assert.deepEqual(await leggiProfilo(new TextEncoder().encode('non sono una foto')), {
    formato: 'altro',
    profilo: undefined,
  });
});

test('il profilo sRGB generato vale come quello di macOS', async () => {
  const icc = join(cartella, 'nostro.icc');
  await writeFile(icc, profiloSrgb());
  const nostro = await conProfilo(base, icc, join(cartella, 'nostro.png'));
  const apple = await conProfilo(base, PROFILI.srgb, join(cartella, 'apple.png'));

  assert.equal(descrizioneIcc(profiloSrgb()), NOME_SRGB);
  assert.deepEqual(await leggi(nostro), { formato: 'png', profilo: NOME_SRGB });
  // Stessi pixel, due profili sRGB: portati in Display P3 da ColorSync devono coincidere.
  const daNostro = join(cartella, 'da-nostro.png');
  const daApple = join(cartella, 'da-apple.png');
  await run('sips', ['-M', PROFILI.p3, 'relative', nostro, '--out', daNostro]);
  await run('sips', ['-M', PROFILI.p3, 'relative', apple, '--out', daApple]);
  const a = primoPixel(await readFile(daNostro));
  const b = primoPixel(await readFile(daApple));
  assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 1), `${a} contro ${b}`);
  assert.notDeepEqual(b, [200, 100, 50]); // la conversione c'è stata davvero
});
