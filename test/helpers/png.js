// PNG minimale per i test: crea immagini a tinta unita e ne legge i pixel
// senza passare da sips, così il controllo dei colori resta indipendente.
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FIRMA = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export const PROFILI = {
  srgb: '/System/Library/ColorSync/Profiles/sRGB Profile.icc',
  p3: '/System/Library/ColorSync/Profiles/Display P3.icc',
  adobe: '/System/Library/ColorSync/Profiles/AdobeRGB1998.icc',
};

function chunk(tipo, dati) {
  const lunghezza = Buffer.alloc(4);
  lunghezza.writeUInt32BE(dati.length);
  const corpo = Buffer.concat([Buffer.from(tipo, 'latin1'), dati]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo));
  return Buffer.concat([lunghezza, corpo, crc]);
}

export function pngTintaUnita([r, g, b], larghezza = 8, altezza = 8) {
  const riga = 1 + larghezza * 3;
  const grezzi = Buffer.alloc(altezza * riga);
  for (let y = 0; y < altezza; y++) {
    for (let x = 0; x < larghezza; x++) {
      const o = y * riga + 1 + x * 3;
      grezzi[o] = r;
      grezzi[o + 1] = g;
      grezzi[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(larghezza, 0);
  ihdr.writeUInt32BE(altezza, 4);
  ihdr[8] = 8; // bit per canale
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    FIRMA,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(grezzi)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Legge il primo pixel di un PNG a 8 bit (RGB o RGBA), filtri compresi.
export function primoPixel(png) {
  if (!png.subarray(0, 8).equals(FIRMA)) throw new Error('non è un PNG');
  let pos = 8;
  let larghezza, profondita, tipoColore;
  const idat = [];
  while (pos < png.length) {
    const lunghezza = png.readUInt32BE(pos);
    const tipo = png.toString('latin1', pos + 4, pos + 8);
    const dati = png.subarray(pos + 8, pos + 8 + lunghezza);
    if (tipo === 'IHDR') {
      larghezza = dati.readUInt32BE(0);
      profondita = dati[8];
      tipoColore = dati[9];
    } else if (tipo === 'IDAT') {
      idat.push(dati);
    }
    pos += 12 + lunghezza;
  }
  if (profondita !== 8 || ![2, 6].includes(tipoColore)) {
    throw new Error(`PNG non gestito: ${profondita} bit, tipo ${tipoColore}`);
  }
  const canali = tipoColore === 6 ? 4 : 3;
  const grezzi = inflateSync(Buffer.concat(idat));
  // Prima riga: il filtro può usare solo il pixel a sinistra (Sub, Average, Paeth).
  const filtro = grezzi[0];
  const riga = grezzi.subarray(1, 1 + larghezza * canali);
  const pixel = Buffer.from(riga.subarray(0, canali));
  if (![0, 1, 2, 3, 4].includes(filtro)) throw new Error(`filtro ${filtro} sconosciuto`);
  // Sul primo pixel della prima riga tutti i filtri si riducono al valore grezzo:
  // a sinistra e sopra non c'è niente (vale 0).
  return [pixel[0], pixel[1], pixel[2]];
}

export async function conProfilo(file, profilo, uscita) {
  await run('sips', ['-e', profilo, file, '--out', uscita]);
  return uscita;
}

export async function profiloDi(file) {
  const { stdout } = await run('sips', ['-g', 'profile', file]);
  const m = stdout.match(/profile: (.*)/);
  return m && m[1].trim() !== '<nil>' ? m[1].trim() : null;
}
