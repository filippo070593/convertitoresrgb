// Prova la pagina in un Chrome headless con un profilo temporaneo, pilotato
// via Chrome DevTools Protocol con il WebSocket di Node: nessuna dipendenza.
// La conversione la fa il browser; i file scaricati si controllano con sips.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, access, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as aspetta } from 'node:timers/promises';
import { creaServer } from '../src/server.js';
import { pngTintaUnita, primoPixel, conProfilo, profiloDi, PROFILI } from './helpers/png.js';
import { jpegConExif, orientamento, dimensioni } from './helpers/jpeg.js';

const run = promisify(execFile);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chromeAssente = await access(CHROME).then(() => false, () => true);
const NOME_SRGB = 'sRGB IEC61966-2.1';
// (200, 100, 50) in Display P3 vale (215, 93, 31) in sRGB.
const P3_IN_SRGB = [215, 93, 31];
const FOTO = ['p3.png', 'srgb.png', 'senza.png', 'p3-ruotata.jpg', 'finta.jpg'];
const FOTO_CARTELLA = [
  'Vacanze/Giorno 1/Sera/p3.png',
  'Vacanze/Giorno 1/Sera/ruotata.jpg',
  'Vacanze/Giorno 1/srgb.png',
  'Vacanze/p3.png',
];
const OPZIONI = { skip: chromeAssente && 'Chrome non installato', timeout: 90000 };

let cartella, profilo, download, server, chrome, cdp, sessione, indirizzo;

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.prossimo = 0;
    this.inAttesa = new Map();
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      const attesa = this.inAttesa.get(m.id);
      if (!attesa) return;
      this.inAttesa.delete(m.id);
      m.error ? attesa.ko(new Error(m.error.message)) : attesa.ok(m.result);
    });
  }
  invia(method, params = {}, sessionId) {
    const id = ++this.prossimo;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((ok, ko) => this.inAttesa.set(id, { ok, ko }));
  }
}

async function finche(condizione, messaggio, limite = 15000) {
  const fine = Date.now() + limite;
  while (Date.now() < fine) {
    const valore = await condizione();
    if (valore) return valore;
    await aspetta(100);
  }
  throw new Error(`Tempo scaduto: ${messaggio}`);
}

async function valuta(espressione) {
  const { result, exceptionDetails } = await cdp.invia(
    'Runtime.evaluate',
    { expression: espressione, returnByValue: true, awaitPromise: true },
    sessione,
  );
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

function vicino(reale, atteso, tolleranza) {
  assert.ok(reale.every((v, i) => Math.abs(v - atteso[i]) <= tolleranza), `pixel ${reale} invece di ${atteso}`);
}

const leggiRighe = () => valuta(`[...document.querySelectorAll('#elenco tbody tr')].map((r) => ({
  nome: r.cells[0].textContent,
  profilo: r.cells[1].textContent,
  esito: r.cells[2].textContent,
  stato: r.dataset.stato,
  azione: r.dataset.azione ?? null,
  scarica: r.querySelector('a[download]')?.getAttribute('download') ?? null,
}))`);

async function convertiEAspetta() {
  await valuta("document.querySelector('#converti').click()");
  await finche(
    () => valuta("[...document.querySelectorAll('#elenco tbody tr')].every((r) => ['fatta', 'errore'].includes(r.dataset.stato))"),
    'fine delle conversioni',
  );
}

// Clic su «Scarica tutte», attesa dello ZIP ed estrazione in una cartella nuova.
// La cartella dei download si svuota prima: così il nome del file non conta.
async function scaricaZip(cartellaEstratta) {
  for (const f of await readdir(download)) await rm(join(download, f), { force: true });
  await valuta("document.querySelector('#zip').click()");
  const nomeFile = await finche(
    () => readdir(download).then((f) => f.find((n) => n.endsWith('.zip'))),
    'download dello ZIP',
  );
  await mkdir(cartellaEstratta);
  await run('python3', ['-I', '-c',
    'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])',
    join(download, nomeFile), cartellaEstratta]);
  return elencoFile(cartellaEstratta);
}

// Tutti i file sotto una cartella, con il percorso relativo, in ordine.
async function elencoFile(dir) {
  const voci = await readdir(dir, { recursive: true, withFileTypes: true });
  return voci.filter((v) => v.isFile()).map((v) => relative(dir, join(v.parentPath, v.name))).sort();
}

async function apriPagina() {
  await cdp.invia('Page.navigate', { url: 'about:blank' }, sessione);
  await cdp.invia('Page.navigate', { url: indirizzo }, sessione);
  // Gli script module girano prima di DOMContentLoaded: a pagina completa app.js è pronto.
  await finche(() => valuta("location.href.startsWith('http') && document.readyState === 'complete'"), 'caricamento della pagina');
}

async function scegliFile(selettore, percorsi) {
  const { root } = await cdp.invia('DOM.getDocument', {}, sessione);
  const { nodeId } = await cdp.invia('DOM.querySelector', { nodeId: root.nodeId, selector: selettore }, sessione);
  assert.ok(nodeId, `${selettore} non c'è`);
  await cdp.invia('DOM.setFileInputFiles', { files: percorsi, nodeId }, sessione);
}

// Trascina file o cartelle del disco sulla zona, come dal Finder.
async function trascina(percorsi) {
  const [x, y] = await valuta(`(() => {
    const r = document.querySelector('#zona').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  const data = { items: [], files: percorsi, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await cdp.invia('Input.dispatchDragEvent', { type, x, y, data }, sessione);
  }
}

async function aspettaRighe(n) {
  const conta = () => valuta("document.querySelectorAll('#elenco tbody tr').length");
  await finche(async () => (await conta()) === n, `${n} righe`).catch(async (e) => {
    throw new Error(`${e.message}, ce ne sono ${await conta()}: ${JSON.stringify(await leggiRighe())}`);
  });
}

before(async () => {
  if (chromeAssente) return;
  cartella = await mkdtemp(join(tmpdir(), 'srgb-ui-'));
  profilo = await mkdtemp(join(tmpdir(), 'srgb-chrome-'));
  download = await mkdtemp(join(tmpdir(), 'srgb-download-'));
  const base = join(cartella, 'senza.png');
  await writeFile(base, pngTintaUnita([200, 100, 50]));
  await conProfilo(base, PROFILI.p3, join(cartella, 'p3.png'));
  await conProfilo(base, PROFILI.srgb, join(cartella, 'srgb.png'));
  // JPEG 8×4 in Display P3, da ruotare di 90° (orientamento EXIF 6).
  const larga = join(cartella, 'larga.png');
  await writeFile(larga, pngTintaUnita([200, 100, 50], 8, 4));
  await jpegConExif(await conProfilo(larga, PROFILI.p3, join(cartella, 'larga-p3.png')),
    join(cartella, 'p3-ruotata.jpg'), { orientamento: 6, artista: 'Filippo Prova' });
  await writeFile(join(cartella, 'finta.jpg'), 'non sono una foto');

  // Cartella su tre livelli, con due p3.png in posti diversi e tre file da ignorare.
  const sera = join(cartella, 'Vacanze', 'Giorno 1', 'Sera');
  await mkdir(sera, { recursive: true });
  await copyFile(join(cartella, 'p3.png'), join(cartella, 'Vacanze', 'p3.png'));
  await copyFile(join(cartella, 'srgb.png'), join(cartella, 'Vacanze', 'Giorno 1', 'srgb.png'));
  await copyFile(join(cartella, 'p3.png'), join(sera, 'p3.png'));
  await copyFile(join(cartella, 'p3-ruotata.jpg'), join(sera, 'ruotata.jpg'));
  await writeFile(join(cartella, 'Vacanze', '.DS_Store'), 'x');
  await writeFile(join(cartella, 'Vacanze', 'Giorno 1', 'video.mov'), 'x');
  await writeFile(join(cartella, 'Vacanze', 'Giorno 1', 'IMG_0001.AAE'), 'x');

  // URL_PAGINA=https://… prova il sito pubblicato invece del server locale.
  if (process.env.URL_PAGINA) {
    indirizzo = process.env.URL_PAGINA;
  } else {
    server = creaServer();
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    indirizzo = `http://127.0.0.1:${server.address().port}/`;
  }

  chrome = spawn(CHROME, [
    '--headless=new', `--user-data-dir=${profilo}`, '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: 'ignore', detached: true }); // gruppo di processi suo, per chiuderlo tutto
  const attivo = join(profilo, 'DevToolsActivePort');
  const [porta, percorso] = await finche(
    () => readFile(attivo, 'utf8').then((t) => t.trim().split('\n'), () => null),
    'avvio di Chrome',
  );
  const ws = new WebSocket(`ws://127.0.0.1:${porta}${percorso}`);
  await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; });
  cdp = new Cdp(ws);
  const { targetId } = await cdp.invia('Target.createTarget', { url: 'about:blank' });
  ({ sessionId: sessione } = await cdp.invia('Target.attachToTarget', { targetId, flatten: true }));
  await cdp.invia('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: download });
});

after(async () => {
  if (chromeAssente) return;
  cdp?.ws.close();
  // Il profilo si cancella solo a Chrome chiuso, processi figli compresi:
  // uccidendo solo il principale, il servizio di rete continua a scriverci.
  if (chrome && chrome.exitCode === null) {
    await new Promise((ok) => { chrome.once('exit', ok); process.kill(-chrome.pid, 'SIGKILL'); });
  }
  if (server) await new Promise((ok) => server.close(ok));
  for (const c of [cartella, profilo, download]) await rm(c, { recursive: true, force: true, maxRetries: 3 });
});

test('la pagina converte nel browser le foto scelte e le scarica in uno ZIP', OPZIONI, async () => {
  await apriPagina();
  await scegliFile('#scelta', FOTO.map((n) => join(cartella, n)));
  await aspettaRighe(FOTO.length);
  await convertiEAspetta();

  const righe = await leggiRighe();
  assert.deepEqual(righe.map(({ nome, stato, azione, scarica }) => ({ nome, stato, azione, scarica })), [
    { nome: 'p3.png', stato: 'fatta', azione: 'convertita', scarica: 'p3.png' },
    { nome: 'srgb.png', stato: 'fatta', azione: 'gia-srgb', scarica: 'srgb.png' },
    { nome: 'senza.png', stato: 'fatta', azione: 'senza-profilo', scarica: 'senza.png' },
    { nome: 'p3-ruotata.jpg', stato: 'fatta', azione: 'convertita', scarica: 'p3-ruotata.jpg' },
    { nome: 'finta.jpg', stato: 'errore', azione: null, scarica: null },
  ]);
  assert.equal(righe[0].profilo, 'Display P3');
  assert.match(righe[4].esito, /non riesce ad aprire/);

  const uno = join(cartella, 'zip-originale');
  assert.deepEqual(await scaricaZip(uno),['p3-ruotata.jpg', 'p3.png', 'senza.png', 'srgb.png']);

  // P3 → sRGB: colori convertiti e profilo sRGB.
  assert.equal(await profiloDi(join(uno, 'p3.png')), NOME_SRGB);
  vicino(primoPixel(await readFile(join(uno, 'p3.png'))), P3_IN_SRGB, 2);
  // Già sRGB: identica.
  assert.deepEqual(await readFile(join(uno, 'srgb.png')), await readFile(join(cartella, 'srgb.png')));
  // Senza profilo: marcata sRGB, colori uguali.
  assert.equal(await profiloDi(join(uno, 'senza.png')), NOME_SRGB);
  vicino(primoPixel(await readFile(join(uno, 'senza.png'))), [200, 100, 50], 0);
  // JPEG ruotato: pixel girati dal browser, orientamento a 1, EXIF copiati.
  const ruotata = join(uno, 'p3-ruotata.jpg');
  const datiRuotata = await readFile(ruotata);
  assert.equal(await profiloDi(ruotata), NOME_SRGB);
  assert.deepEqual(await dimensioni(ruotata), [4, 8]);
  assert.equal(orientamento(datiRuotata), 1);
  assert.ok(datiRuotata.includes('Filippo Prova'), 'EXIF non copiati');
  const comePng = join(cartella, 'ruotata.png');
  await run('sips', ['-s', 'format', 'png', ruotata, '--out', comePng]);
  vicino(primoPixel(await readFile(comePng)), P3_IN_SRGB, 3);

  // Passando a JPEG le foto tornano da convertire e escono tutte in JPEG.
  await valuta("const f = document.querySelector('#formato'); f.value = 'jpeg'; f.dispatchEvent(new Event('change'))");
  assert.equal(await valuta("document.querySelectorAll('#elenco tbody tr[data-stato=\"attesa\"]').length"), 4);
  await convertiEAspetta();
  const due = join(cartella, 'zip-jpeg');
  const nomi = await scaricaZip(due);
  assert.deepEqual(nomi, ['p3-ruotata.jpg', 'p3.jpg', 'senza.jpg', 'srgb.jpg']);
  for (const n of nomi) {
    const dati = await readFile(join(due, n));
    assert.deepEqual([...dati.subarray(0, 2)], [0xff, 0xd8], `${n} non è un JPEG`);
    assert.equal(await profiloDi(join(due, n)), NOME_SRGB, `${n} non è sRGB`);
  }
});

const nomiRighe = async () => (await leggiRighe()).map((r) => r.nome).sort();
const riepilogo = () => valuta("document.querySelector('#riepilogo').textContent");

test('una cartella trascinata entra con tutte le sottocartelle e lo ZIP ne tiene la struttura', OPZIONI, async () => {
  await apriPagina();
  await trascina([join(cartella, 'Vacanze')]);
  await aspettaRighe(FOTO_CARTELLA.length);

  assert.deepEqual(await nomiRighe(), FOTO_CARTELLA);
  assert.match(await riepilogo(), /3 file ignorati/);

  await convertiEAspetta();
  const uno = join(cartella, 'zip-cartella');
  assert.deepEqual(await scaricaZip(uno), FOTO_CARTELLA);
  const vacanze = join(cartella, 'Vacanze');
  assert.deepEqual(await readFile(join(uno, 'Vacanze/Giorno 1/srgb.png')), await readFile(join(vacanze, 'Giorno 1/srgb.png')));
  vicino(primoPixel(await readFile(join(uno, 'Vacanze/p3.png'))), P3_IN_SRGB, 2);
  vicino(primoPixel(await readFile(join(uno, 'Vacanze/Giorno 1/Sera/p3.png'))), P3_IN_SRGB, 2);
  assert.deepEqual(await dimensioni(join(uno, 'Vacanze/Giorno 1/Sera/ruotata.jpg')), [4, 8]);

  // In JPEG la struttura resta la stessa, cambiano solo le estensioni.
  await valuta("const f = document.querySelector('#formato'); f.value = 'jpeg'; f.dispatchEvent(new Event('change'))");
  await convertiEAspetta();
  const due = join(cartella, 'zip-cartella-jpeg');
  assert.deepEqual(await scaricaZip(due), FOTO_CARTELLA.map((p) => p.replace(/\.png$/, '.jpg')).sort());
});

test('anche il pulsante «Scegli una cartella» prende tutte le sottocartelle', OPZIONI, async () => {
  await apriPagina();
  await scegliFile('#sceltaCartella', [join(cartella, 'Vacanze')]);
  await aspettaRighe(FOTO_CARTELLA.length);

  assert.deepEqual(await nomiRighe(), FOTO_CARTELLA);
  assert.match(await riepilogo(), /3 file ignorati/);
});
