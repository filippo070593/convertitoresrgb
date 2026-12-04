// Percorsi delle foto prese dalle cartelle, per tenere la stessa struttura nello ZIP.

// Formati che almeno un browser sa aprire. I RAW restano fuori: nessuno li apre.
const ESTENSIONI_FOTO = new Set([
  'jpg', 'jpeg', 'jpe', 'png', 'heic', 'heif', 'webp', 'avif', 'gif', 'bmp', 'tif', 'tiff',
]);

// I file nascosti (.DS_Store, ._IMG_0001.jpg di macOS) non sono foto.
export function eImmagine(nome) {
  if (nome.startsWith('.')) return false;
  const punto = nome.lastIndexOf('.');
  return punto > 0 && ESTENSIONI_FOTO.has(nome.slice(punto + 1).toLowerCase());
}

// Percorso relativo con le barre "/", senza pezzi vuoti, "." o "..".
export function pulisciPercorso(percorso) {
  return percorso
    .split(/[/\\]/)
    .filter((pezzo) => pezzo && pezzo !== '.' && pezzo !== '..')
    .join('/');
}

// Stessa cartella della foto di partenza, con il nome del file convertito.
export function percorsoUscita(percorso, nomeNuovo) {
  const barra = percorso.lastIndexOf('/');
  return barra < 0 ? nomeNuovo : `${percorso.slice(0, barra + 1)}${nomeNuovo}`;
}
