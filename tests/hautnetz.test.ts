import { describe, expect, test } from 'vitest';
import formM from '../public/modelle/hautform-m.bin?inline';
import formW from '../public/modelle/hautform-w.bin?inline';
import rohM from '../public/modelle/koerper-m.json?raw';
import rohW from '../public/modelle/koerper-w.json?raw';
import { entpacke } from '../src/avatar/daten';
import { entpackeHautform, HautVerformer, KANTE_MAX, setzeFort, stammUV, verfeinere } from '../src/avatar/hautnetz';
import { hautZone } from '../src/avatar/hautzone';
import { gemeinsameDreiecke, normalen } from '../src/avatar/masken';
import { Verformer } from '../src/avatar/morph';

const puffer = (url: string) => { const s = atob(url.slice(url.indexOf(',') + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };

describe.each([['m', rohM, formM], ['w', rohW, formW]])('Hautnetz %s', (_, roh, bin) => {
  const daten = entpacke(JSON.parse(roh)), k = daten.koerper, zone = hautZone(daten), h = verfeinere(k, zone);

  test('feines Netz: alte Punkte behalten ihre Nummer, Eltern stehen vor ihren Kindern', () => {
    expect(h.basis).toBe(k.punkte);
    expect(Array.from(h.quelle.subarray(0, h.uvBasis))).toEqual(Array.from(k.quelle));
    for (let i = 0; i < h.kanten.length; i++) expect(h.kanten[i]).toBeLessThan(h.basis + (i >> 1));
    expect(Math.max(...Array.from({ length: 200 }, (_, j) => stammUV(h, h.uvPunkte - 1 - j)))).toBeLessThan(h.uvBasis);
  });

  test('kein Riss: jede Kante gehört wie im groben Netz zu höchstens zwei Dreiecken, Randkanten entstehen keine', () => {
    const rand = (T: ArrayLike<number>) => { const z = new Map<number, number>(); for (let t = 0; t < T.length; t += 3) for (let c = 0; c < 3; c++) { const a = T[t + c], b = T[t + (c + 1) % 3], s = Math.min(a, b) * 65536 * 2 + Math.max(a, b); z.set(s, (z.get(s) ?? 0) + 1); } return [...z.values()]; };
    const grob = rand(Uint32Array.from(k.dreiecke, j => k.quelle[j])), fein = rand(h.dreieckeG);
    // offene Ränder des Körpernetzes (Augen, Mund) liegen in der Kopfzone und bleiben ungeteilt
    expect(fein.filter(x => x === 1).length).toBe(grob.filter(x => x === 1).length);
    const max = (l: number[]) => l.reduce((a, b) => Math.max(a, b), 0);
    expect(max(fein)).toBe(max(grob));
  });

  test('am Rumpf und an den Gliedern sind die Kanten fein genug für Muskelkanten', () => {
    const v = new Verformer(k), hv = new HautVerformer(h); v.verforme(() => 0.5, 0.5); hv.verforme(v.pos, v.nor);
    const z = setzeFort(Float32Array.from({ length: h.punkte }, (_, i) => zone[i] ?? 0), h.kanten, h.basis), l: number[] = [];
    for (let t = 0; t < h.dreieckeG.length; t += 3) { const [a, b, c] = h.dreieckeG.subarray(t, t + 3); if (z[a] + z[b] + z[c] > 0) continue; l.push(Math.hypot(hv.pos[3 * a] - hv.pos[3 * b], hv.pos[3 * a + 1] - hv.pos[3 * b + 1], hv.pos[3 * a + 2] - hv.pos[3 * b + 2])); }
    l.sort((x, y) => x - y);
    expect(l[Math.floor(0.95 * l.length)]).toBeLessThan(1.25 * KANTE_MAX);
  });

  test('Hautform passt zum Netz; Kopf, Hände und Füße bleiben unverändert und hell', () => {
    const f = entpackeHautform(puffer(bin), h);
    let falsch = 0, aussen = 0;
    for (let i = 0; i < k.punkte; i++) { if (zone[i] < 0.99) continue; if (Math.abs(f.versatz[i]) > 0.0007 || f.frei[i] < 0.95) falsch++; }
    expect(falsch).toBe(0);
    for (const x of f.versatz) if (x > 0.004) aussen++;
    expect(aussen).toBeGreaterThan(3000);      // die Muskeln heben die Haut wirklich an
    expect(Math.max(...f.versatz)).toBeLessThan(0.032);
    expect(() => entpackeHautform(new ArrayBuffer(12), h)).toThrow();
  });
});

// Brust des Mannes: Die Muskelvorlage endet über der Brustwarze; die Hautform legt die Brustkante 2,8 cm darunter.
describe('Brustform Mann', () => {
  const daten = entpacke(JSON.parse(rohM)), k = daten.koerper, h = verfeinere(k, hautZone(daten)), f = entpackeHautform(puffer(formM), h), hv = new HautVerformer(h);
  hv.verforme(k.grund, normalen(k.grund, gemeinsameDreiecke(k)));
  const vornZ = daten.gelenke['l-shoulder'][2], WARZE = [0.103, 1.305];
  // mittlerer Versatz (mm) der Hautpunkte im Umkreis von 1,2 cm um (x, y) auf der Vorderseite, beide Körperhälften
  const hoehe = (x: number, y: number) => {
    let s = 0, z = 0;
    for (let i = 0; i < h.punkte; i++) if (hv.pos[3 * i + 2] > vornZ && Math.hypot(Math.abs(hv.pos[3 * i]) - x, hv.pos[3 * i + 1] - y) < 0.012) { s += f.versatz[i]; z++; }
    expect(z).toBeGreaterThan(3);
    return 1000 * s / z;
  };
  test('die Brustwarze sitzt auf dem Brustmuskel, die Kante liegt darunter', () => {
    const warze = hoehe(WARZE[0], WARZE[1]), darunter = hoehe(WARZE[0], WARZE[1] - 0.05);
    expect(warze).toBeGreaterThan(9);
    expect(warze - darunter).toBeGreaterThan(6);
  });
  test('zwischen den Brustmuskeln bleibt die Rinne am Brustbein', () => {
    expect(hoehe(0.07, 1.37) - hoehe(0, 1.37)).toBeGreaterThan(4);
  });
  test('die Unterkante läuft vom Brustbein waagrecht nach außen: auch innen reicht der Muskel bis unter die Höhe der Brustwarze', () => {
    const innen = hoehe(0.045, WARZE[1] - 0.012);
    expect(innen).toBeGreaterThan(8);
    expect(innen - hoehe(0.045, WARZE[1] - 0.055)).toBeGreaterThan(5);
  });
});
