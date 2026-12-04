// Profili colore: lettura da JPEG, PNG e HEIC/AVIF, e un profilo sRGB da incorporare.
import { iccDaJpeg } from './jpeg.js';
import { ePng, chunkPng } from './png.js';

export const NOME_SRGB = 'sRGB IEC61966-2.1';

const testo = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const stringa = (byte, da, a) => String.fromCharCode(...byte.subarray(da, a));

// Descrizione del profilo ICC: tag 'desc' di tipo 'desc' (v2) o 'mluc' (v4).
export function descrizioneIcc(icc) {
  const vista = new DataView(icc.buffer, icc.byteOffset, icc.byteLength);
  const tag = vista.getUint32(128);
  for (let i = 0; i < tag; i++) {
    const voce = 132 + i * 12;
    if (stringa(icc, voce, voce + 4) !== 'desc') continue;
    const inizio = vista.getUint32(voce + 4);
    const tipo = stringa(icc, inizio, inizio + 4);
    if (tipo === 'desc') {
      const n = vista.getUint32(inizio + 8);
      return stringa(icc, inizio + 12, inizio + 12 + n).replace(/\0+$/, '');
    }
    if (tipo === 'mluc') {
      const lunghezza = vista.getUint32(inizio + 20);
      const da = inizio + vista.getUint32(inizio + 24);
      let s = '';
      for (let k = 0; k < lunghezza; k += 2) s += String.fromCharCode(vista.getUint16(da + k));
      return s.replace(/\0+$/, '');
    }
  }
  return null;
}

async function decomprimi(dati) {
  const flusso = new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(flusso).arrayBuffer());
}

// Primari dei codici CICP (ITU-T H.273), usati da cICP nei PNG e da nclx negli HEIC.
const PRIMARI_CICP = { 1: NOME_SRGB, 9: 'Rec. ITU-R BT.2020', 12: 'Display P3' };
const descriviCicp = (primari) => PRIMARI_CICP[primari] ?? `CICP, primari ${primari}`;

// Precedenza della specifica PNG: cICP, poi iCCP, poi sRGB.
async function profiloPng(png) {
  const colore = {};
  for (const c of chunkPng(png)) {
    if (c.tipo === 'IDAT') break;
    colore[c.tipo] ??= c.dati;
  }
  if (colore.cICP) return descriviCicp(colore.cICP[0]);
  if (colore.iCCP) {
    const fineNome = colore.iCCP.indexOf(0);
    return descrizioneIcc(await decomprimi(colore.iCCP.subarray(fineNome + 2)));
  }
  return colore.sRGB ? NOME_SRGB : null;
}

// HEIC e AVIF (ISOBMFF): il colore sta nella proprietà 'colr' in meta/iprp/ipco.
function* scatole(byte, inizio, fine) {
  const vista = new DataView(byte.buffer, byte.byteOffset, byte.byteLength);
  for (let p = inizio; p + 8 <= fine;) {
    let dimensione = vista.getUint32(p);
    let testa = 8;
    if (dimensione === 1) {
      dimensione = Number(vista.getBigUint64(p + 8));
      testa = 16;
    } else if (dimensione === 0) {
      dimensione = fine - p;
    }
    if (dimensione < testa) return;
    yield { tipo: stringa(byte, p + 4, p + 8), inizio: p + testa, fine: Math.min(p + dimensione, fine) };
    p += dimensione;
  }
}

function profiloHeif(byte) {
  const trova = (tipo, inizio, fine) => [...scatole(byte, inizio, fine)].find((s) => s.tipo === tipo);
  const meta = trova('meta', 0, byte.length);
  const iprp = meta && trova('iprp', meta.inizio + 4, meta.fine); // meta ha 4 byte di versione
  const ipco = iprp && trova('ipco', iprp.inizio, iprp.fine);
  if (!ipco) return null;
  let daNclx = null;
  for (const s of scatole(byte, ipco.inizio, ipco.fine)) {
    if (s.tipo !== 'colr') continue;
    const tipo = stringa(byte, s.inizio, s.inizio + 4);
    if (tipo === 'prof' || tipo === 'rICC') return descrizioneIcc(byte.subarray(s.inizio + 4, s.fine));
    if (tipo === 'nclx' && !daNclx) {
      daNclx = descriviCicp((byte[s.inizio + 4] << 8) | byte[s.inizio + 5]);
    }
  }
  return daNclx;
}

// profilo: descrizione, null se il file non ne ha, undefined se il formato non lo leggiamo.
export async function leggiProfilo(byte) {
  if (byte[0] === 0xff && byte[1] === 0xd8) {
    const icc = iccDaJpeg(byte);
    return { formato: 'jpeg', profilo: icc ? descrizioneIcc(icc) : null };
  }
  if (ePng(byte)) return { formato: 'png', profilo: await profiloPng(byte) };
  if (stringa(byte, 4, 8) === 'ftyp') {
    const marca = stringa(byte, 8, 12);
    const formato = marca.startsWith('avi') ? 'avif' : 'heic';
    return { formato, profilo: profiloHeif(byte) };
  }
  return { formato: 'altro', profilo: undefined };
}

// Profilo sRGB ICC v2 (il più compatibile), generato qui: nessun file di terzi.
let profiloInCache = null;

export function profiloSrgb() {
  if (profiloInCache) return profiloInCache;
  const s15 = (v) => Math.round(v * 65536);
  const xyz = (x, y, z) => {
    const b = new Uint8Array(20);
    const v = new DataView(b.buffer);
    b.set(testo('XYZ '));
    [x, y, z].forEach((n, i) => v.setInt32(8 + i * 4, s15(n)));
    return b;
  };
  const desc = (() => {
    const n = NOME_SRGB.length + 1;
    const b = new Uint8Array(12 + n + 78); // + Unicode (8) + ScriptCode (70) vuoti
    new DataView(b.buffer).setUint32(8, n);
    b.set(testo('desc'));
    b.set(testo(NOME_SRGB), 12);
    return b;
  })();
  const cprt = (() => {
    const t = 'Nessun copyright, libero uso';
    const b = new Uint8Array(8 + t.length + 1);
    b.set(testo('text'));
    b.set(testo(t), 8);
    return b;
  })();
  const curva = (() => {
    const punti = 1024;
    const b = new Uint8Array(12 + punti * 2);
    const v = new DataView(b.buffer);
    b.set(testo('curv'));
    v.setUint32(8, punti);
    for (let i = 0; i < punti; i++) {
      const x = i / (punti - 1);
      const y = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      v.setUint16(12 + i * 2, Math.round(y * 65535));
    }
    return b;
  })();
  // Primari sRGB adattati a D50 (Bradford), come nel profilo sRGB IEC61966-2.1.
  const dati = {
    desc,
    cprt,
    wtpt: xyz(0.9642, 1, 0.8249),
    rXYZ: xyz(0.4360747, 0.2225045, 0.0139322),
    gXYZ: xyz(0.3850649, 0.7168786, 0.0971045),
    bXYZ: xyz(0.1430804, 0.0606169, 0.7141733),
    rTRC: curva,
  };
  const tag = [...Object.keys(dati), 'gTRC', 'bTRC'];
  const posizioni = {};
  let pos = 128 + 4 + tag.length * 12;
  for (const [nome, b] of Object.entries(dati)) {
    posizioni[nome] = pos;
    pos += Math.ceil(b.length / 4) * 4;
  }
  posizioni.gTRC = posizioni.bTRC = posizioni.rTRC; // le tre curve sono uguali
  const icc = new Uint8Array(pos);
  const v = new DataView(icc.buffer);
  v.setUint32(0, pos);
  v.setUint32(8, 0x02100000); // versione 2.1
  icc.set(testo('mntrRGB XYZ '), 12);
  [2026, 1, 1, 0, 0, 0].forEach((n, i) => v.setUint16(24 + i * 2, n));
  icc.set(testo('acsp'), 36);
  [0.9642, 1, 0.8249].forEach((n, i) => v.setInt32(68 + i * 4, s15(n))); // illuminante D50
  v.setUint32(128, tag.length);
  tag.forEach((nome, i) => {
    const voce = 132 + i * 12;
    const sorgente = nome === 'gTRC' || nome === 'bTRC' ? 'rTRC' : nome;
    icc.set(testo(nome), voce);
    v.setUint32(voce + 4, posizioni[nome]);
    v.setUint32(voce + 8, dati[sorgente].length);
  });
  for (const [nome, b] of Object.entries(dati)) icc.set(b, posizioni[nome]);
  profiloInCache = icc;
  return icc;
}
