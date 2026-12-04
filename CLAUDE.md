# Convertitore sRGB

Pagina statica in `docs/`, pubblicata da GitHub Pages (branch `main`, cartella `/docs`): https://filippo070593.github.io/convertitoresrgb/. La conversione avviene nel browser (canvas sRGB); `src/server.js` serve solo `docs/` per provarla in locale. Test con `npm test` (node:test), solo su macOS.

- Nella pagina solo percorsi relativi (`./app.js`): su Pages il sito sta sotto `/convertitoresrgb/`. C'è un test che lo controlla.
- `sips` serve solo nei test, come verifica indipendente (profili, pixel). `sips -s format bmp` su un file con profilo converte già i colori in sRGB: i pixel veri si leggono decodificando il PNG (`test/helpers/png.js`).
- sips scrive nei PNG anche un chunk `cICP`, che per la specifica vale più di `iCCP` e `sRGB`: va letto per primo e tolto quando si marca sRGB.
- `sips -g orientation` non legge un EXIF scritto a mano nei JPEG: l'orientamento si controlla con `test/helpers/jpeg.js` e con le dimensioni dopo la rotazione fatta dal browser.
- Il test della pagina pilota Chrome headless via CDP con il `WebSocket` di Node e un profilo in `mkdtemp`. Chrome parte con `detached: true` e alla fine si uccide tutto il gruppo (`process.kill(-pid)`): uccidendo solo il principale, il servizio di rete continua a scrivere nel profilo e `rm` dà ENOTEMPTY o lascia la cartella.
- Con `Browser.setDownloadBehavior` `allow`, Chrome headless sovrascrive un download con lo stesso nome invece di creare `nome (1).zip`: il test svuota la cartella dei download prima di ogni ZIP.
- Cartelle nel test via CDP: `Input.dispatchDragEvent` (dragEnter, dragOver, drop) con `data.files` = percorso di una cartella arriva alla pagina come voce di cartella (`webkitGetAsEntry`), e `DOM.setFileInputFiles` con una cartella su un input `webkitdirectory` riempie `webkitRelativePath`. Funzionano entrambi in Chrome headless.
- Nel drop le voci (`webkitGetAsEntry`) vanno prese prima di ogni `await`: dopo l'evento il DataTransfer è vuoto. `readEntries` restituisce blocchi da 100: si legge fino al blocco vuoto (`docs/raccolta.js`).
- `URL_PAGINA=<url> node --test test/interfaccia.test.js` prova il sito pubblicato.
