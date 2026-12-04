# Convertitore sRGB

Node senza dipendenze (`src/server.js`, `src/converti.js`) più la pagina in `public/`. La conversione la fa `sips` di macOS. Test con `npm test` (node:test).

- `sips -s format bmp` su un file con profilo converte già i colori in sRGB: per leggere i pixel veri nei test si decodifica il PNG (`test/helpers/png.js`).
- Il test dell'interfaccia pilota Chrome headless via CDP con il `WebSocket` di Node e un profilo in `mkdtemp`. Chrome parte con `detached: true` e alla fine si uccide tutto il gruppo (`process.kill(-pid)`): uccidendo solo il principale, il servizio di rete continua a scrivere nel profilo e `rm` dà ENOTEMPTY o lascia la cartella.
- Senza `-s formatOptions` sips riscrive i JPEG a qualità più bassa (un file da 597 KB a qualità 95 diventava 398 KB): il codice usa 95.
- `sips -g format` su un file che non è un'immagine risponde con l'estensione e codice 0: l'immagine si riconosce da `pixelWidth`, che lì è `<nil>`.
