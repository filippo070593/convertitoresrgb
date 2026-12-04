// Conversione in sRGB con sips, lo strumento di macOS che usa ColorSync.
import { execFile } from 'node:child_process';
import { copyFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const PROFILO_SRGB = '/System/Library/ColorSync/Profiles/sRGB Profile.icc';
const QUALITA = '95';
// Formati che sips sa anche scrivere: gli altri (RAW, WebP…) escono in JPEG.
const SCRIVIBILI = new Set(['jpeg', 'png', 'tiff', 'heic']);
const CON_QUALITA = new Set(['jpeg', 'heic']);

async function sips(argomenti) {
  try {
    const { stdout } = await run('sips', argomenti);
    return stdout;
  } catch (errore) {
    const dettaglio = (errore.stderr || errore.message).trim().split('\n')[0];
    throw new Error(`sips non è riuscito a elaborare il file: ${dettaglio}`);
  }
}

function proprieta(stdout, chiave) {
  const riga = stdout.match(new RegExp(`^\\s*${chiave}: (.*)$`, 'm'));
  const valore = riga?.[1].trim();
  return valore && valore !== '<nil>' ? valore : null;
}

export async function leggiInfo(file) {
  const out = await sips(['-g', 'profile', '-g', 'format', '-g', 'pixelWidth', file]);
  return {
    profilo: proprieta(out, 'profile'),
    formato: proprieta(out, 'format'),
    immagine: proprieta(out, 'pixelWidth') !== null,
  };
}

function scegliFormato(formatoIngresso, richiesto) {
  if (richiesto === 'jpeg') return 'jpeg';
  return SCRIVIBILI.has(formatoIngresso) ? formatoIngresso : 'jpeg';
}

// Converte `ingresso` in sRGB e scrive `uscita`.
// - profilo non sRGB: conversione colorimetrica relativa verso sRGB;
// - già sRGB: copia identica se il formato non cambia;
// - senza profilo: per convenzione è già sRGB, riceve solo il profilo.
export async function convertiInSrgb(ingresso, uscita, { formato = 'originale' } = {}) {
  const info = await leggiInfo(ingresso);
  if (!info.immagine) throw new Error("Il file non è un'immagine che macOS sa leggere");

  const formatoFinale = scegliFormato(info.formato, formato);
  const argomenti = [];
  let azione;
  if (!info.profilo) {
    azione = 'senza-profilo';
    argomenti.push('-e', PROFILO_SRGB);
  } else if (/sRGB/i.test(info.profilo)) {
    azione = 'gia-srgb';
  } else {
    azione = 'convertita';
    argomenti.push('-M', PROFILO_SRGB, 'relative');
  }

  if (azione === 'gia-srgb' && formatoFinale === info.formato) {
    await copyFile(ingresso, uscita);
  } else {
    if (formatoFinale !== info.formato) argomenti.push('-s', 'format', formatoFinale);
    if (CON_QUALITA.has(formatoFinale)) argomenti.push('-s', 'formatOptions', QUALITA);
    await sips([...argomenti, ingresso, '--out', uscita]);
  }
  return { azione, profiloOriginale: info.profilo, formato: formatoFinale };
}
