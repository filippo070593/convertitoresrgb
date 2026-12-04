// ZIP senza compressione (le foto sono già compresse), per browser e Node.
// Limiti del formato ZIP classico: 4 GB in totale e 65535 file.

const TABELLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(byte) {
  let c = 0xffffffff;
  for (let i = 0; i < byte.length; i++) c = TABELLA_CRC[(c ^ byte[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function oraDos(d) {
  return {
    ora: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    data: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// I nomi uguali (anche solo per maiuscole, come li vede macOS) diventano "nome (2).jpg".
function nomeUnico(nome, usati) {
  const punto = nome.lastIndexOf('.');
  const base = punto > 0 ? nome.slice(0, punto) : nome;
  const ext = punto > 0 ? nome.slice(punto) : '';
  let candidato = nome;
  for (let n = 2; usati.has(candidato.toLowerCase()); n++) candidato = `${base} (${n})${ext}`;
  usati.add(candidato.toLowerCase());
  return candidato;
}

const UTF8 = 0x0800;

export async function creaZip(voci, quando = new Date()) {
  if (voci.length > 0xffff) throw new Error('Troppi file per un solo ZIP (massimo 65535)');
  const { ora, data } = oraDos(quando);
  const usati = new Set();
  const parti = [];
  const centrale = [];
  let posizione = 0;

  for (const voce of voci) {
    const nome = new TextEncoder().encode(nomeUnico(voce.nome, usati));
    const byte = new Uint8Array(await voce.dati.arrayBuffer());
    const crc = crc32(byte);

    const locale = new DataView(new ArrayBuffer(30));
    locale.setUint32(0, 0x04034b50, true);
    locale.setUint16(4, 20, true);
    locale.setUint16(6, UTF8, true);
    locale.setUint16(8, 0, true); // nessuna compressione
    locale.setUint16(10, ora, true);
    locale.setUint16(12, data, true);
    locale.setUint32(14, crc, true);
    locale.setUint32(18, byte.length, true);
    locale.setUint32(22, byte.length, true);
    locale.setUint16(26, nome.length, true);

    const voceCentrale = new DataView(new ArrayBuffer(46));
    voceCentrale.setUint32(0, 0x02014b50, true);
    voceCentrale.setUint16(4, 20, true);
    voceCentrale.setUint16(6, 20, true);
    voceCentrale.setUint16(8, UTF8, true);
    voceCentrale.setUint16(12, ora, true);
    voceCentrale.setUint16(14, data, true);
    voceCentrale.setUint32(16, crc, true);
    voceCentrale.setUint32(20, byte.length, true);
    voceCentrale.setUint32(24, byte.length, true);
    voceCentrale.setUint16(28, nome.length, true);
    voceCentrale.setUint32(42, posizione, true);

    parti.push(locale, nome, voce.dati);
    centrale.push(voceCentrale, nome);
    posizione += 30 + nome.length + byte.length;
    if (posizione > 0xffffffff) throw new Error('Le foto superano i 4 GB di uno ZIP: scaricale in più volte');
  }

  const dimensioneCentrale = centrale.reduce((s, p) => s + p.byteLength, 0);
  const fine = new DataView(new ArrayBuffer(22));
  fine.setUint32(0, 0x06054b50, true);
  fine.setUint16(8, voci.length, true);
  fine.setUint16(10, voci.length, true);
  fine.setUint32(12, dimensioneCentrale, true);
  fine.setUint32(16, posizione, true);

  return new Blob([...parti, ...centrale, fine], { type: 'application/zip' });
}
