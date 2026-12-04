// Raccolta delle foto da file scelti, da una cartella scelta o da un trascinamento,
// con il percorso relativo che servirà a rifare la stessa struttura nello ZIP.
// I file scelti uno per uno si prendono tutti; dalle cartelle solo le foto.
import { eImmagine, pulisciPercorso } from './percorsi.js';

const ordineNaturale = (a, b) => a.localeCompare(b, undefined, { numeric: true });

export function daFileScelti(lista) {
  return [...lista].map((file) => ({ file, percorso: file.name }));
}

function soloFoto(voci) {
  const foto = voci.filter((v) => eImmagine(v.file.name));
  return { foto, ignorati: voci.length - foto.length };
}

// Pulsante «Scegli una cartella» (input webkitdirectory): ogni file ha il suo
// webkitRelativePath, che comincia con il nome della cartella scelta.
export function daCartellaScelta(lista) {
  const voci = [...lista].map((file) => ({ file, percorso: pulisciPercorso(file.webkitRelativePath || file.name) }));
  voci.sort((a, b) => ordineNaturale(a.percorso, b.percorso));
  return soloFoto(voci);
}

const fileDi = (voce) => new Promise((ok, ko) => voce.file(ok, ko));

async function figli(cartella) {
  const lettore = cartella.createReader();
  const tutti = [];
  // readEntries restituisce i file a blocchi (100 alla volta in Chrome):
  // si continua finché arriva un blocco vuoto.
  for (;;) {
    const blocco = await new Promise((ok, ko) => lettore.readEntries(ok, ko));
    if (!blocco.length) return tutti.sort((a, b) => ordineNaturale(a.name, b.name));
    tutti.push(...blocco);
  }
}

async function daCartella(cartella) {
  const foto = [];
  let ignorati = 0;
  for (const voce of await figli(cartella)) {
    if (voce.isDirectory) {
      const sotto = await daCartella(voce);
      foto.push(...sotto.foto);
      ignorati += sotto.ignorati;
    } else if (eImmagine(voce.name)) {
      foto.push({ file: await fileDi(voce), percorso: pulisciPercorso(voce.fullPath) });
    } else {
      ignorati++;
    }
  }
  return { foto, ignorati };
}

export async function daTrascinamento(dataTransfer) {
  // Le voci vanno prese subito, prima di ogni await: finito l'evento drop
  // il DataTransfer si svuota.
  const voci = [...dataTransfer.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.());
  if (!voci.length || voci.some((v) => !v)) return { foto: daFileScelti(dataTransfer.files), ignorati: 0 };

  const foto = [];
  let ignorati = 0;
  for (const voce of voci) {
    if (voce.isDirectory) {
      const sotto = await daCartella(voce);
      foto.push(...sotto.foto);
      ignorati += sotto.ignorati;
    } else {
      foto.push({ file: await fileDi(voce), percorso: voce.name });
    }
  }
  return { foto, ignorati };
}
