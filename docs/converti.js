// Conversione in sRGB nel browser: le foto non lasciano il dispositivo.
// Il browser applica il profilo della foto quando la disegna su un canvas,
// che è in sRGB: i pixel letti dal canvas sono già convertiti.
import { leggiProfilo, profiloSrgb } from './profili.js';
import { componiJpeg, estraiExif, exifSenzaRotazione } from './jpeg.js';
import { marcaSrgbPng } from './png.js';

const QUALITA_JPEG = 0.95;
const MIME = { jpeg: 'image/jpeg', png: 'image/png' };
const ESTENSIONI = { jpeg: ['.jpg', '.jpeg', '.jpe'], png: ['.png'] };

// Tiene il nome della foto; cambia l'estensione solo se cambia il formato.
export function nomeUscita(nome, formato) {
  const punto = nome.lastIndexOf('.');
  const ext = punto > 0 ? nome.slice(punto) : '';
  if (ESTENSIONI[formato].includes(ext.toLowerCase())) return nome;
  return nome.slice(0, nome.length - ext.length) + ESTENSIONI[formato][0];
}

function messaggioNonApribile(tipo) {
  if (tipo === 'heic') return 'Questo browser non apre gli HEIC: usa Safari, oppure esporta la foto in JPEG';
  return 'Il browser non riesce ad aprire questo file come immagine';
}

// Disegna la foto su un canvas sRGB. L'orientamento EXIF lo applica il browser.
async function disegna(file, tipo, sfondoBianco) {
  let sorgente;
  let url = null;
  try {
    sorgente = await createImageBitmap(file);
  } catch {
    // Safari apre gli HEIC con <img> anche dove createImageBitmap rinuncia.
    url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(messaggioNonApribile(tipo));
    }
    sorgente = img;
  }
  const larghezza = sorgente.width;
  const altezza = sorgente.height;
  const canvas = document.createElement('canvas');
  canvas.width = larghezza;
  canvas.height = altezza;
  const contesto = canvas.getContext('2d', { colorSpace: 'srgb' });
  if (!contesto) throw new Error('Foto troppo grande per questo browser');
  if (sfondoBianco) {
    // Il JPEG non ha trasparenza: senza fondo le parti trasparenti diventerebbero nere.
    contesto.fillStyle = '#fff';
    contesto.fillRect(0, 0, larghezza, altezza);
  }
  contesto.drawImage(sorgente, 0, 0);
  sorgente.close?.();
  if (url) URL.revokeObjectURL(url);
  return canvas;
}

async function codifica(canvas, formato) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, MIME[formato], QUALITA_JPEG));
  canvas.width = canvas.height = 0; // libera subito la memoria del canvas
  if (!blob) throw new Error('Foto troppo grande per questo browser');
  return new Uint8Array(await blob.arrayBuffer());
}

// formato: 'originale' (JPEG e PNG restano tali, il resto esce in JPEG) o 'jpeg'.
// azione: 'convertita', 'gia-srgb' o 'senza-profilo'.
export async function convertiFile(file, { formato = 'originale' } = {}) {
  const byte = new Uint8Array(await file.arrayBuffer());
  const { formato: tipo, profilo } = await leggiProfilo(byte);
  const giaSrgb = typeof profilo === 'string' && /sRGB/i.test(profilo);

  // Già sRGB e il formato va bene: la foto resta identica, HEIC compresi.
  if (giaSrgb && (formato === 'originale' || tipo === 'jpeg')) {
    return { blob: file, nome: file.name, azione: 'gia-srgb', profiloOriginale: profilo };
  }

  const formatoUscita = formato === 'jpeg' || !(tipo in MIME) ? 'jpeg' : tipo;
  const nome = nomeUscita(file.name, formatoUscita);
  const marca = (dati, exif = null) =>
    formatoUscita === 'jpeg' ? componiJpeg(dati, { icc: profiloSrgb(), exif }) : marcaSrgbPng(dati);

  // Senza profilo vale già come sRGB: basta dichiararlo, senza ricodificare.
  if (profilo === null && formatoUscita === tipo) {
    const blob = new Blob([marca(byte)], { type: MIME[tipo] });
    return { blob, nome, azione: 'senza-profilo', profiloOriginale: null };
  }

  const canvas = await disegna(file, tipo, formatoUscita === 'jpeg');
  const exif = tipo === 'jpeg' ? exifSenzaRotazione(estraiExif(byte)) : null;
  const uscita = marca(await codifica(canvas, formatoUscita), exif);
  return {
    blob: new Blob([uscita], { type: MIME[formatoUscita] }),
    nome,
    azione: profilo === null ? 'senza-profilo' : giaSrgb ? 'gia-srgb' : 'convertita',
    profiloOriginale: profilo,
  };
}
