# Convertitore sRGB

Piccola pagina web per convertire in sRGB le foto scelte.

**Da usare qui:** <https://filippo070593.github.io/convertitoresrgb/>

La conversione avviene nel browser: le foto non lasciano il dispositivo e non passano da nessun server.
Funziona da Mac, Windows, iPhone e Android.

## Cosa fa a ogni foto

| Foto di partenza | Risultato |
|---|---|
| Profilo diverso da sRGB (Display P3, Adobe RGB, ProPhoto…) | Colori convertiti in sRGB dalla gestione colore del browser, profilo sRGB incorporato |
| Già in sRGB | Restituita identica, byte per byte, se il formato non cambia |
| Senza profilo | Considerata già sRGB, come fanno browser e programmi: riceve la marcatura sRGB senza essere ricodificata |
| File che non è un'immagine | Errore nella riga, le altre proseguono |

- Formato: «Mantieni quello della foto» tiene JPEG e PNG; gli altri (HEIC, WebP…) escono in JPEG. Con «JPEG» escono tutte in JPEG.
- I JPEG riscritti hanno qualità 95, il profilo sRGB incorporato e gli EXIF dell'originale (data, fotocamera, GPS), con l'orientamento già applicato ai pixel.
- I PNG ricevono il chunk `sRGB`.
- Si possono trascinare o scegliere anche cartelle, con sottocartelle a qualsiasi livello: nello ZIP ogni foto torna nella sua cartella, con la stessa struttura (`Vacanze/Giorno 1/Sera/IMG_0001.jpg`). Dalle cartelle si prendono solo le foto; video, `.DS_Store`, `.AAE` e RAW vengono saltati e contati nel riepilogo. Su iPhone Safari non permette di scegliere cartelle.
- Ogni foto si scarica dalla sua riga, oppure tutte insieme con «Scarica tutte (.zip)». Lo ZIP non comprime (le foto lo sono già) e regge fino a 4 GB.
- Cambiando formato dopo una conversione, le foto già pronte tornano «Da convertire».

## Limiti

- **HEIC**: li apre solo Safari (Mac e iPhone). Chrome e Firefox non li leggono, a meno che non siano già in sRGB: in quel caso la foto resta com'è senza bisogno di aprirla. Dagli HEIC gli EXIF non vengono copiati.
- **RAW**: non si aprono nel browser.
- L'uscita è a 8 bit per canale.
- Safari su iPhone limita la dimensione dei canvas: con foto molto grandi la conversione può fallire con «Foto troppo grande per questo browser». Su iPhone non è ancora stato provato.

## In locale

Serve Node 22 o più recente, senza dipendenze da installare.

```sh
npm start
```

Poi si apre <http://localhost:4173> (un'altra porta con `PORT=5000 npm start`). Il server serve solo la cartella `docs/` e ascolta solo su 127.0.0.1.

## Pubblicazione

GitHub Pages pubblica la cartella `docs/` del branch `main`: ogni push su `main` aggiorna il sito.

## Test

```sh
npm test
```

I test girano su macOS: usano `sips` per creare le foto di prova e per controllare i risultati con ColorSync. Il test della pagina apre Google Chrome headless con un profilo temporaneo (se Chrome non c'è viene saltato). Lo stesso test si lancia anche contro il sito pubblicato:

```sh
URL_PAGINA=https://filippo070593.github.io/convertitoresrgb/ node --test test/interfaccia.test.js
```
