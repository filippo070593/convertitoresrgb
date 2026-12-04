import { creaZip } from './zip.js';

const $ = (selettore) => document.querySelector(selettore);
const scelta = $('#scelta');
const zona = $('#zona');
const formato = $('#formato');
const bottoneConverti = $('#converti');
const bottoneZip = $('#zip');
const bottoneSvuota = $('#svuota');
const tabella = $('#elenco');
const corpo = tabella.tBodies[0];
const riepilogo = $('#riepilogo');

const IN_PARALLELO = 2;
const ESITI = {
  convertita: 'Convertita in sRGB',
  'gia-srgb': 'Già in sRGB',
  'senza-profilo': 'Senza profilo: considerata sRGB, profilo aggiunto',
};

let foto = [];
let inCorso = false;

function disegna(voce) {
  const [nome, profilo, esito, azioni] = voce.riga.cells;
  voce.riga.dataset.stato = voce.stato;
  if (voce.stato === 'fatta') voce.riga.dataset.azione = voce.azione;
  else delete voce.riga.dataset.azione;

  nome.textContent = voce.file.name;
  profilo.textContent = voce.stato === 'fatta' ? voce.profilo || 'nessuno' : '';
  esito.textContent = {
    attesa: 'Da convertire',
    corso: 'In conversione…',
    fatta: voce.nome === voce.file.name ? ESITI[voce.azione] : `${ESITI[voce.azione]} → ${voce.nome}`,
    errore: voce.errore,
  }[voce.stato];
  azioni.replaceChildren();
  if (voce.stato === 'fatta') {
    const link = document.createElement('a');
    link.href = voce.url;
    link.download = voce.nome;
    link.textContent = 'Scarica';
    azioni.append(link);
  }
}

function aggiorna() {
  const conta = (stato) => foto.filter((v) => v.stato === stato).length;
  const contaAzione = (azione) => foto.filter((v) => v.stato === 'fatta' && v.azione === azione).length;
  const daFare = conta('attesa');

  tabella.hidden = foto.length === 0;
  formato.disabled = inCorso;
  bottoneConverti.disabled = inCorso || daFare === 0;
  bottoneConverti.textContent = inCorso
    ? 'Conversione in corso…'
    : `Converti in sRGB${daFare ? ` (${daFare})` : ''}`;
  bottoneZip.disabled = inCorso || conta('fatta') === 0;
  bottoneSvuota.disabled = inCorso || foto.length === 0;

  const parti = [
    [foto.length, 'foto'],
    [contaAzione('convertita'), 'convertite'],
    [contaAzione('gia-srgb'), 'già in sRGB'],
    [contaAzione('senza-profilo'), 'senza profilo'],
    [conta('errore'), 'con errore'],
    [daFare, 'da convertire'],
  ].filter(([n]) => n > 0);
  riepilogo.textContent = parti.map(([n, testo]) => `${n} ${testo}`).join(' · ');
}

function aggiungi(file) {
  for (const f of file) {
    const riga = corpo.insertRow();
    for (let i = 0; i < 4; i++) riga.insertCell();
    const voce = { file: f, stato: 'attesa', riga };
    foto.push(voce);
    disegna(voce);
  }
  aggiorna();
}

function rimettiInAttesa(voce) {
  if (voce.url) URL.revokeObjectURL(voce.url);
  Object.assign(voce, { stato: 'attesa', url: null, blob: null, nome: null, azione: null, profilo: null });
  disegna(voce);
}

async function convertiUna(voce) {
  voce.stato = 'corso';
  disegna(voce);
  try {
    const parametri = new URLSearchParams({ nome: voce.file.name, formato: formato.value });
    const risposta = await fetch(`/api/converti?${parametri}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: voce.file,
    });
    if (!risposta.ok) {
      const dettaglio = await risposta.json().catch(() => null);
      throw new Error(dettaglio?.errore ?? `Errore del server (${risposta.status})`);
    }
    voce.blob = await risposta.blob();
    voce.nome = decodeURIComponent(risposta.headers.get('x-nome'));
    voce.azione = risposta.headers.get('x-azione');
    voce.profilo = decodeURIComponent(risposta.headers.get('x-profilo-originale') ?? '');
    voce.url = URL.createObjectURL(voce.blob);
    voce.stato = 'fatta';
  } catch (errore) {
    voce.stato = 'errore';
    voce.errore = errore instanceof TypeError ? 'Server non raggiungibile: è ancora acceso?' : errore.message;
  }
  disegna(voce);
  aggiorna();
}

async function convertiTutte() {
  inCorso = true;
  aggiorna();
  const coda = foto.filter((v) => v.stato === 'attesa');
  const lavoratori = Array.from({ length: IN_PARALLELO }, async () => {
    while (coda.length) await convertiUna(coda.shift());
  });
  await Promise.all(lavoratori);
  inCorso = false;
  aggiorna();
}

function scarica(blob, nome) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function scaricaZip() {
  const testo = bottoneZip.textContent;
  bottoneZip.disabled = true;
  bottoneZip.textContent = 'Preparo lo ZIP…';
  try {
    const fatte = foto.filter((v) => v.stato === 'fatta');
    scarica(await creaZip(fatte.map((v) => ({ nome: v.nome, dati: v.blob }))), 'foto-srgb.zip');
  } catch (errore) {
    alert(errore.message);
  } finally {
    bottoneZip.textContent = testo;
    aggiorna();
  }
}

function svuota() {
  for (const voce of foto) if (voce.url) URL.revokeObjectURL(voce.url);
  foto = [];
  corpo.replaceChildren();
  aggiorna();
}

scelta.addEventListener('change', () => {
  aggiungi(scelta.files);
  scelta.value = ''; // così si possono riscegliere gli stessi file
});

// Senza preventDefault il browser aprirebbe la foto trascinata al posto della pagina.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
zona.addEventListener('dragover', () => zona.classList.add('sopra'));
zona.addEventListener('dragleave', () => zona.classList.remove('sopra'));
zona.addEventListener('drop', (e) => {
  zona.classList.remove('sopra');
  aggiungi(e.dataTransfer.files);
});

// Cambiando formato le foto già pronte vanno rifatte nel formato nuovo.
formato.addEventListener('change', () => {
  foto.filter((v) => v.stato === 'fatta').forEach(rimettiInAttesa);
  aggiorna();
});

bottoneConverti.addEventListener('click', convertiTutte);
bottoneZip.addEventListener('click', scaricaZip);
bottoneSvuota.addEventListener('click', svuota);
aggiorna();
