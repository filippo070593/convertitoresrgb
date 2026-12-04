// Chunk PNG: lettura e marcatura sRGB.
import { crc32 } from './crc32.js';

const FIRMA = [137, 80, 78, 71, 13, 10, 26, 10];
// Chunk che descrivono lo spazio colore (cICP ha la precedenza su tutti) e
// i metadati HDR: con il chunk sRGB non servono più.
const COLORE = new Set(['cICP', 'iCCP', 'sRGB', 'gAMA', 'cHRM', 'mDCV', 'cLLI']);

export function ePng(byte) {
  return FIRMA.every((b, i) => byte[i] === b);
}

export function chunkPng(png) {
  const vista = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const elenco = [];
  for (let p = 8; p + 12 <= png.length;) {
    const lunghezza = vista.getUint32(p);
    const tipo = String.fromCharCode(...png.subarray(p + 4, p + 8));
    elenco.push({ tipo, inizio: p, dati: png.subarray(p + 8, p + 8 + lunghezza), fine: p + 12 + lunghezza });
    if (tipo === 'IEND') break;
    p += 12 + lunghezza;
  }
  return elenco;
}

function chunk(tipo, dati) {
  const uscita = new Uint8Array(12 + dati.length);
  const vista = new DataView(uscita.buffer);
  vista.setUint32(0, dati.length);
  uscita.set(Uint8Array.from(tipo, (c) => c.charCodeAt(0)), 4);
  uscita.set(dati, 8);
  vista.setUint32(8 + dati.length, crc32(uscita.subarray(4, 8 + dati.length)));
  return uscita;
}

// Dichiara il PNG in sRGB (intento percettivo) togliendo le altre indicazioni di colore.
export function marcaSrgbPng(png) {
  const parti = [png.subarray(0, 8)];
  for (const c of chunkPng(png)) {
    if (COLORE.has(c.tipo)) continue;
    parti.push(png.subarray(c.inizio, c.fine));
    if (c.tipo === 'IHDR') parti.push(chunk('sRGB', new Uint8Array([0])));
  }
  const uscita = new Uint8Array(parti.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parti) {
    uscita.set(p, pos);
    pos += p.length;
  }
  return uscita;
}
