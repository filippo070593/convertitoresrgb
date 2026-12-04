// Prova la pagina in un Chrome headless con un profilo temporaneo, pilotato
// via Chrome DevTools Protocol con il WebSocket di Node: nessuna dipendenza.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as aspetta } from 'node:timers/promises';
import { creaServer } from '../src/server.js';
import { pngTintaUnita, conProfilo, PROFILI } from './helpers/png.js';

const run = promisify(execFile);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chromeAssente = await access(CHROME).then(() => false, () => true);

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

before(async () => {
  if (chromeAssente) return;
  cartella = await mkdtemp(join(tmpdir(), 'srgb-ui-'));
  profilo = await mkdtemp(join(tmpdir(), 'srgb-chrome-'));
  download = await mkdtemp(join(tmpdir(), 'srgb-download-'));
  const base = join(cartella, 'base.png');
  await writeFile(base, pngTintaUnita([200, 100, 50]));
  await conProfilo(base, PROFILI.p3, join(cartella, 'p3.png'));
  await conProfilo(base, PROFILI.srgb, join(cartella, 'srgb.png'));
  await writeFile(join(cartella, 'finta.jpg'), 'non sono una foto');

  server = creaServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  indirizzo = `http://127.0.0.1:${server.address().port}/`;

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
  await new Promise((ok) => server.close(ok));
  for (const c of [cartella, profilo, download]) await rm(c, { recursive: true, force: true, maxRetries: 3 });
});

test('dalla pagina si convertono le foto scelte e si scaricano tutte in uno ZIP', { skip: chromeAssente && 'Chrome non installato', timeout: 60000 }, async () => {
  await cdp.invia('Page.navigate', { url: indirizzo }, sessione);
  // Gli script module girano prima di DOMContentLoaded: a pagina completa app.js è pronto.
  await finche(() => valuta("location.href.startsWith('http') && document.readyState === 'complete'"), 'caricamento della pagina');

  const { root } = await cdp.invia('DOM.getDocument', {}, sessione);
  const { nodeId } = await cdp.invia('DOM.querySelector', { nodeId: root.nodeId, selector: '#scelta' }, sessione);
  const file = ['p3.png', 'srgb.png', 'finta.jpg'].map((n) => join(cartella, n));
  await cdp.invia('DOM.setFileInputFiles', { files: file, nodeId }, sessione);

  await finche(() => valuta("document.querySelectorAll('#elenco tbody tr').length === 3"), 'righe delle foto');
  await valuta("document.querySelector('#converti').click()");
  await finche(
    () => valuta("[...document.querySelectorAll('#elenco tbody tr')].every((r) => ['fatta', 'errore'].includes(r.dataset.stato))"),
    'fine delle conversioni',
  );

  const righe = await valuta(`[...document.querySelectorAll('#elenco tbody tr')].map((r) => ({
    nome: r.cells[0].textContent,
    profilo: r.cells[1].textContent,
    esito: r.cells[2].textContent,
    stato: r.dataset.stato,
    azione: r.dataset.azione,
    scarica: r.querySelector('a[download]')?.getAttribute('download') ?? null,
  }))`);
  assert.deepEqual(righe.map(({ nome, stato, azione, scarica }) => ({ nome, stato, azione, scarica })), [
    { nome: 'p3.png', stato: 'fatta', azione: 'convertita', scarica: 'p3.png' },
    { nome: 'srgb.png', stato: 'fatta', azione: 'gia-srgb', scarica: 'srgb.png' },
    { nome: 'finta.jpg', stato: 'errore', azione: undefined, scarica: null },
  ]);
  assert.equal(righe[0].profilo, 'Display P3');
  assert.match(righe[2].esito, /non è un'immagine/);

  await valuta("document.querySelector('#zip').click()");
  const zip = join(download, 'foto-srgb.zip');
  await finche(() => readdir(download).then((f) => f.includes('foto-srgb.zip')), 'download dello ZIP');
  const { stdout } = await run('python3', ['-I', '-c',
    'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print("\\n".join(z.namelist()))',
    zip]);
  assert.deepEqual(stdout.trim().split('\n'), ['p3.png', 'srgb.png']);
});
