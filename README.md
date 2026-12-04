# Convertitore sRGB

Piccola interfaccia web, solo in locale, per convertire in sRGB le foto scelte.
Gira su macOS: la conversione la fa `sips`, lo strumento di sistema che usa ColorSync.
Nessuna dipendenza da installare, basta Node 22 o più recente.

## Avvio

```sh
npm start
```

Poi si apre <http://localhost:4173> (un'altra porta con `PORT=5000 npm start`).
Il server ascolta solo su 127.0.0.1.

## Cosa fa a ogni foto

| Foto di partenza | Risultato |
|---|---|
| Profilo diverso da sRGB (Display P3, Adobe RGB, ProPhoto…) | Colori convertiti in sRGB (intento colorimetrico relativo) e profilo sRGB incorporato |
| Già in sRGB | Restituita identica, byte per byte, se il formato non cambia |
| Senza profilo | Considerata già sRGB, come fanno browser e programmi: riceve il profilo sRGB, i colori non cambiano |
| File che non è un'immagine | Errore nella riga, le altre proseguono |

- Formato: «Mantieni quello della foto» tiene JPEG, PNG, TIFF e HEIC; gli altri (RAW, WebP…) escono in JPEG. Con «JPEG» escono tutte in JPEG.
- I JPEG e gli HEIC riscritti hanno qualità 95. I metadati (EXIF, data di scatto) restano quelli dell'originale.
- Ogni foto si scarica dalla sua riga, oppure tutte insieme con «Scarica tutte (.zip)». Lo ZIP non comprime (le foto lo sono già) e regge fino a 4 GB.
- Cambiando formato dopo una conversione, le foto già pronte tornano «Da convertire».

## Test

```sh
npm test
```

Il test dell'interfaccia apre la pagina in Google Chrome headless con un profilo temporaneo; se Chrome non c'è viene saltato.
