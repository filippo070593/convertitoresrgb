import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eImmagine, pulisciPercorso, percorsoUscita } from '../docs/percorsi.js';

test('dalle cartelle si prendono solo le foto che il browser può aprire', () => {
  for (const nome of ['IMG_0001.jpg', 'a.JPEG', 'b.png', 'IMG_0002.HEIC', 'c.heif', 'd.webp', 'e.avif', 'f.tif']) {
    assert.ok(eImmagine(nome), `${nome} dovrebbe essere presa`);
  }
  for (const nome of ['.DS_Store', '._IMG_0001.jpg', 'video.mov', 'IMG_0001.AAE', 'raw.CR2', 'note.txt', 'senza-estensione']) {
    assert.ok(!eImmagine(nome), `${nome} dovrebbe essere ignorata`);
  }
});

test('i percorsi restano relativi e senza passi indietro', () => {
  assert.equal(pulisciPercorso('/Vacanze/Giorno 1/Sera/IMG.jpg'), 'Vacanze/Giorno 1/Sera/IMG.jpg');
  assert.equal(pulisciPercorso('Vacanze/../../etc/./foto.jpg'), 'Vacanze/etc/foto.jpg');
  assert.equal(pulisciPercorso('a\\b\\c.jpg'), 'a/b/c.jpg');
});

test('il file convertito resta nella sua cartella, con il nome nuovo', () => {
  assert.equal(percorsoUscita('Vacanze/Giorno 1/IMG.HEIC', 'IMG.jpg'), 'Vacanze/Giorno 1/IMG.jpg');
  assert.equal(percorsoUscita('IMG.png', 'IMG.png'), 'IMG.png');
});
