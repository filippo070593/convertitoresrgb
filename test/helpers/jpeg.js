// JPEG per i test: crea foto con EXIF scelti e ne legge le parti che servono,
// senza usare i moduli della pagina.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';

const run = promisify(execFile);

function segmenti(jpeg) {
  const elenco = [];
  let p = 2;
  while (jpeg[p] === 0xff && jpeg[p + 1] !== 0xda) {
    const fine = p + 2 + jpeg.readUInt16BE(p + 2);
    elenco.push({ marker: jpeg[p + 1], inizio: p, fine });
    p = fine;
  }
  return { elenco, corpo: p };
}

const eExif = (jpeg, s) => s.marker === 0xe1 && jpeg.toString('latin1', s.inizio + 4, s.inizio + 10) === 'Exif\0\0';

// APP1 Exif little endian con Orientation e Artist.
function segmentoExif({ orientamento, artista }) {
  const testo = Buffer.from(`${artista}\0`, 'latin1');
  const tiff = Buffer.alloc(8 + 2 + 2 * 12 + 4);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  tiff.writeUInt16LE(0x0112, 10); // Orientation, SHORT
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientamento, 18);
  tiff.writeUInt16LE(0x013b, 22); // Artist, ASCII
  tiff.writeUInt16LE(2, 24);
  tiff.writeUInt32LE(testo.length, 26);
  tiff.writeUInt32LE(tiff.length, 30);
  const dati = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, testo]);
  const testa = Buffer.from([0xff, 0xe1, 0, 0]);
  testa.writeUInt16BE(dati.length + 2, 2);
  return Buffer.concat([testa, dati]);
}

// Converte un PNG in JPEG con sips (tenendo il profilo) e sostituisce gli EXIF.
export async function jpegConExif(png, uscita, exif) {
  await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '100', png, '--out', uscita]);
  const jpeg = await readFile(uscita);
  const { elenco, corpo } = segmenti(jpeg);
  const parti = [jpeg.subarray(0, 2)];
  const [primo, ...resto] = elenco;
  if (primo.marker === 0xe0) parti.push(jpeg.subarray(primo.inizio, primo.fine));
  else resto.unshift(primo);
  parti.push(segmentoExif(exif));
  for (const s of resto) if (!eExif(jpeg, s)) parti.push(jpeg.subarray(s.inizio, s.fine));
  parti.push(jpeg.subarray(corpo));
  await writeFile(uscita, Buffer.concat(parti));
  return uscita;
}

export function corpoJpeg(jpeg) {
  return jpeg.subarray(segmenti(jpeg).corpo);
}

export function orientamento(jpeg) {
  const s = segmenti(jpeg).elenco.find((x) => eExif(jpeg, x));
  if (!s) return null;
  const tiff = s.inizio + 10;
  const le = jpeg.toString('latin1', tiff, tiff + 2) === 'II';
  const u16 = (o) => (le ? jpeg.readUInt16LE(o) : jpeg.readUInt16BE(o));
  const u32 = (o) => (le ? jpeg.readUInt32LE(o) : jpeg.readUInt32BE(o));
  const ifd = tiff + u32(tiff + 4);
  for (let i = 0; i < u16(ifd); i++) {
    const voce = ifd + 2 + i * 12;
    if (u16(voce) === 0x0112) return u16(voce + 8);
  }
  return null;
}

export async function dimensioni(file) {
  const { stdout } = await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file]);
  return [Number(stdout.match(/pixelWidth: (\d+)/)[1]), Number(stdout.match(/pixelHeight: (\d+)/)[1])];
}
