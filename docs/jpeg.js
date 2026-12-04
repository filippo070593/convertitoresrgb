// Segmenti JPEG: profilo ICC (APP2) ed EXIF (APP1), senza toccare l'immagine.

const testo = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const FIRMA_ICC = testo('ICC_PROFILE\0');
const FIRMA_EXIF = testo('Exif\0\0');

function iniziaCon(byte, firma, da) {
  return firma.every((b, i) => byte[da + i] === b);
}

function unisci(parti) {
  const uscita = new Uint8Array(parti.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parti) {
    uscita.set(p, pos);
    pos += p.length;
  }
  return uscita;
}

// Segmenti fino all'inizio dei dati compressi (SOS).
export function segmentiJpeg(jpeg) {
  const segmenti = [];
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff && jpeg[p + 1] !== 0xda) {
    const fine = p + 2 + ((jpeg[p + 2] << 8) | jpeg[p + 3]);
    segmenti.push({ marker: jpeg[p + 1], inizio: p, fine });
    p = fine;
  }
  return { segmenti, corpo: p };
}

export const eIcc = (jpeg, s) => s.marker === 0xe2 && iniziaCon(jpeg, FIRMA_ICC, s.inizio + 4);
const eExif = (jpeg, s) => s.marker === 0xe1 && iniziaCon(jpeg, FIRMA_EXIF, s.inizio + 4);

// Profilo ICC, anche se diviso in più segmenti APP2 (ordinati per numero).
export function iccDaJpeg(jpeg) {
  const pezzi = segmentiJpeg(jpeg).segmenti
    .filter((s) => eIcc(jpeg, s))
    .map((s) => ({ numero: jpeg[s.inizio + 16], dati: jpeg.subarray(s.inizio + 18, s.fine) }))
    .sort((a, b) => a.numero - b.numero);
  return pezzi.length ? unisci(pezzi.map((p) => p.dati)) : null;
}

function segmentoIcc(icc) {
  const lunghezza = 2 + FIRMA_ICC.length + 2 + icc.length;
  if (lunghezza > 0xffff) throw new Error('Profilo ICC troppo grande per un solo segmento');
  const testa = new Uint8Array([0xff, 0xe2, lunghezza >> 8, lunghezza & 0xff]);
  return unisci([testa, FIRMA_ICC, new Uint8Array([1, 1]), icc]);
}

export function estraiExif(jpeg) {
  const s = segmentiJpeg(jpeg).segmenti.find((x) => eExif(jpeg, x));
  return s ? jpeg.slice(s.inizio, s.fine) : null;
}

// Il browser ha già ruotato i pixel: l'orientamento dell'EXIF copiato va a 1,
// altrimenti i programmi ruoterebbero la foto una seconda volta.
export function exifSenzaRotazione(segmento) {
  if (!segmento) return null;
  const copia = segmento.slice();
  const vista = new DataView(copia.buffer);
  const tiff = 10; // marker (2) + lunghezza (2) + "Exif\0\0" (6)
  const le = copia[tiff] === 0x49; // "II"
  const ifd = tiff + vista.getUint32(tiff + 4, le);
  if (ifd + 2 > copia.length) return copia;
  const voci = vista.getUint16(ifd, le);
  for (let i = 0; i < voci; i++) {
    const voce = ifd + 2 + i * 12;
    if (voce + 12 > copia.length) break;
    if (vista.getUint16(voce, le) === 0x0112 && vista.getUint16(voce + 2, le) === 3) {
      vista.setUint16(voce + 8, 1, le);
    }
  }
  return copia;
}

// Rimette insieme il JPEG con il profilo e gli EXIF dati, al posto di quelli
// che c'erano. I dati dell'immagine restano gli stessi byte.
export function componiJpeg(jpeg, { icc = null, exif = null } = {}) {
  const { segmenti, corpo } = segmentiJpeg(jpeg);
  const parti = [jpeg.subarray(0, 2)];
  let resto = segmenti;
  if (segmenti[0]?.marker === 0xe0) {
    parti.push(jpeg.subarray(segmenti[0].inizio, segmenti[0].fine)); // JFIF resta primo
    resto = segmenti.slice(1);
  }
  if (exif) parti.push(exif);
  if (icc) parti.push(segmentoIcc(icc));
  for (const s of resto) {
    if ((icc && eIcc(jpeg, s)) || (exif && eExif(jpeg, s))) continue;
    parti.push(jpeg.subarray(s.inizio, s.fine));
  }
  parti.push(jpeg.subarray(corpo));
  return unisci(parti);
}
