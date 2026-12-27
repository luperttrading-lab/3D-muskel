// Backt das Muskelmodell (echte Muskelformen) für Mann und Frau nach public/modelle/muskeln-{m,w}.bin und das daraus
// abgeleitete Hautrelief nach public/modelle/relief-{m,w}.png
// Quelle: BodyParts3D, © The Database Center for Life Science, CC BY 4.0
//   https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip (136 MB, flach entpacken)
// Aufruf: node tools/muskel-backen.mjs <ordner mit den .obj-Dateien> [m|w] [relief]
//   Mann und Frau lassen sich gleichzeitig in zwei Prozessen backen; »relief« erzeugt nur das Hautrelief; ENTWURF=1 rechnet gröber
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createServer } from 'vite';

const [, , ordner, nur, teil] = process.argv;
if (!ordner) { console.error('Aufruf: node tools/muskel-backen.mjs <ordner> [m|w] [relief]'); process.exit(1); }

function pngGrau(d, g) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const block = (typ, inhalt) => {
    const b = Buffer.concat([Buffer.from(typ), inhalt]); let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    const l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(inhalt.length); e.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([l, b, e]);
  };
  const kopf = Buffer.alloc(13); kopf.writeUInt32BE(g, 0); kopf.writeUInt32BE(g, 4); kopf[8] = 8;
  const roh = Buffer.alloc((g + 1) * g);      // Zeilenfilter »Up«: glatte Verläufe packen sich so besser
  for (let y = 0; y < g; y++) { roh[y * (g + 1)] = 2; for (let x = 0; x < g; x++) roh[y * (g + 1) + 1 + x] = (d[y * g + x] - (y ? d[(y - 1) * g + x] : 0)) & 255; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), block('IHDR', kopf), block('IDAT', zlib.deflateSync(roh, { level: 9 })), block('IEND', Buffer.alloc(0))]);
}

const server = await createServer({ cacheDir: 'node_modules/.vite-backen', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { backeMuskeln } = await server.ssrLoadModule('/tools/muskel-kern.ts');
  for (const g of nur ? [nur] : ['m', 'w']) {
    const t0 = Date.now(), { netz, relief } = await backeMuskeln(ordner, g, teil);
    const png = pngGrau(relief, Math.sqrt(relief.length)); fs.writeFileSync(`public/modelle/relief-${g}.png`, png);
    if (netz) fs.writeFileSync(`public/modelle/muskeln-${g}.bin`, netz);
    console.log(g, netz ? `${(netz.length / 1e6).toFixed(2)} MB Muskeln,` : '', (png.length / 1e3).toFixed(0), 'KB Relief in', ((Date.now() - t0) / 1000).toFixed(1), 's');
  }
} finally { await server.close(); }
