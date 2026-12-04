import { creaZip } from './zip.js';
import { convertiFile } from './converti.js';
import { percorsoUscita } from './percorsi.js';
import { daFileScelti, daCartellaScelta, daTrascinamento } from './raccolta.js';

const $ = (selettore) => document.querySelector(selettore);
const scelta = $('#scelta');
const sceltaCartella = $('#sceltaCartella');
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
let ignorati = 0; // file non foto trovati nelle cartelle
let inCorso = false;

function disegna(voce) {
  const [nome, profilo, esito, azioni] = voce.riga.cells;
  voce.riga.dataset.stato = voce.stato;
  if (voce.stato === 'fatta') voce.riga.dataset.azione = voce.azione;
  else delete voce.riga.dataset.azione;

  nome.textContent = voce.percorso;
  // undefined: formato di cui non leggiamo il profilo; null: la foto non ne ha.
  const nomeProfilo = voce.profilo === undefined ? 'non letto' : voce.profilo ?? 'nessuno';
  profilo.textContent = voce.stato === 'fatta' ? nomeProfilo : '';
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
    [contaAzione('convertita'), contaAzione('convertita') === 1 ? 'convertita' : 'convertite'],
    [contaAzione('gia-srgb'), 'già in sRGB'],
    [contaAzione('senza-profilo'), 'senza profilo'],
    [conta('errore'), 'con errore'],
    [daFare, 'da convertire'],
    [ignorati, ignorati === 1 ? 'file ignorato perché non è una foto' : 'file ignorati perché non sono foto'],
  ].filter(([n]) => n > 0);
  riepilogo.textContent = parti.map(([n, testo]) => `${n} ${testo}`).join(' · ');
}

// voci: [{ file, percorso }], dove percorso tiene le cartelle ("Vacanze/Giorno 1/IMG.jpg").
function aggiungi(voci, nuoviIgnorati = 0) {
  for (const { file, percorso } of voci) {
    const riga = corpo.insertRow();
    for (let i = 0; i < 4; i++) riga.insertCell();
    const voce = { file, percorso, stato: 'attesa', riga };
    foto.push(voce);
    disegna(voce);
  }
  ignorati += nuoviIgnorati;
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
    const esito = await convertiFile(voce.file, { formato: formato.value });
    Object.assign(voce, {
      blob: esito.blob,
      nome: esito.nome,
      azione: esito.azione,
      profilo: esito.profiloOriginale,
      url: URL.createObjectURL(esito.blob),
      stato: 'fatta',
    });
  } catch (errore) {
    voce.stato = 'errore';
    voce.errore = errore.message;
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
    // Nello ZIP ogni foto torna nella sua cartella, con la stessa struttura di partenza.
    const voci = fatte.map((v) => ({ nome: percorsoUscita(v.percorso, v.nome), dati: v.blob }));
    scarica(await creaZip(voci), 'foto-srgb.zip');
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
  ignorati = 0;
  corpo.replaceChildren();
  aggiorna();
}

scelta.addEventListener('change', () => {
  aggiungi(daFileScelti(scelta.files));
  scelta.value = ''; // così si possono riscegliere gli stessi file
});

// Su iPhone non si possono scegliere cartelle: il pulsante sparisce.
if (!('webkitdirectory' in sceltaCartella)) $('#perCartella').hidden = true;
sceltaCartella.addEventListener('change', () => {
  const { foto: nuove, ignorati: saltati } = daCartellaScelta(sceltaCartella.files);
  aggiungi(nuove, saltati);
  sceltaCartella.value = '';
});

// Senza preventDefault il browser aprirebbe la foto trascinata al posto della pagina.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
zona.addEventListener('dragover', () => zona.classList.add('sopra'));
zona.addEventListener('dragleave', () => zona.classList.remove('sopra'));
zona.addEventListener('drop', (e) => {
  zona.classList.remove('sopra');
  daTrascinamento(e.dataTransfer)
    .then(({ foto: nuove, ignorati: saltati }) => aggiungi(nuove, saltati))
    .catch((errore) => alert(`Non riesco a leggere i file trascinati: ${errore.message}`));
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
