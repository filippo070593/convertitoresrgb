import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { creaZip } from '../public/zip.js';

const run = promisify(execFile);

// Legge lo ZIP con zipfile di Python: un lettore indipendente dal nostro codice.
const LETTORE = `
import sys, zipfile, json
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None, 'CRC errato'
print(json.dumps({i.filename: z.read(i).decode('latin1') for i in z.infolist()}))
`;

test('creaZip produce uno ZIP valido con nomi accentati e nomi doppi rinominati', async () => {
  const cartella = await mkdtemp(join(tmpdir(), 'srgb-zip-'));
  try {
    const zip = await creaZip([
      { nome: 'a.jpg', dati: new Blob(['prima']) },
      { nome: 'città.png', dati: new Blob([new Uint8Array([0, 1, 2, 255])]) },
      { nome: 'a.jpg', dati: new Blob(['seconda']) },
    ]);
    const file = join(cartella, 'foto.zip');
    await writeFile(file, Buffer.from(await zip.arrayBuffer()));

    const { stdout } = await run('python3', ['-I', '-c', LETTORE, file]);

    assert.deepEqual(JSON.parse(stdout), {
      'a.jpg': 'prima',
      'città.png': '\u0000\u0001\u0002ÿ',
      'a (2).jpg': 'seconda',
    });
  } finally {
    await rm(cartella, { recursive: true, force: true });
  }
});
