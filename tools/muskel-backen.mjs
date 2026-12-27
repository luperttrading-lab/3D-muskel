// Backt das Muskelmodell (echte Muskelformen) für Mann und Frau nach public/modelle/muskeln-{m,w}.bin.
// Quelle: BodyParts3D, © The Database Center for Life Science, CC BY 4.0
//   https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip (136 MB, flach entpacken)
// Aufruf: node tools/muskel-backen.mjs <ordner mit den .obj-Dateien> [m|w], danach node tools/haut-backen.mjs [m|w]
//   Mann und Frau lassen sich gleichzeitig in zwei Prozessen backen; ENTWURF=1 rechnet gröber
import fs from 'node:fs';
import { createServer } from 'vite';

const [, , ordner, nur] = process.argv;
if (!ordner) { console.error('Aufruf: node tools/muskel-backen.mjs <ordner> [m|w]'); process.exit(1); }

const server = await createServer({ cacheDir: 'node_modules/.vite-backen', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { backeMuskeln } = await server.ssrLoadModule('/tools/muskel-kern.ts');
  for (const g of nur ? [nur] : ['m', 'w']) {
    const t0 = Date.now(), netz = await backeMuskeln(ordner, g);
    fs.writeFileSync(`public/modelle/muskeln-${g}.bin`, netz);
    console.log(g, `${(netz.length / 1e6).toFixed(2)} MB Muskeln in`, ((Date.now() - t0) / 1000).toFixed(1), 's');
  }
} finally { await server.close(); }
