import { describe, expect, test } from 'vitest';
import formM from '../public/modelle/hautform-m.bin?inline';
import formW from '../public/modelle/hautform-w.bin?inline';
import rohM from '../public/modelle/koerper-m.json?raw';
import rohW from '../public/modelle/koerper-w.json?raw';
import { entpacke } from '../src/avatar/daten';
import { entpackeHautform, FORM_MU, HautVerformer, KANTE_MAX, setzeFort, stammUV, verfeinere } from '../src/avatar/hautnetz';
import { hautZone } from '../src/avatar/hautzone';
import { gemeinsameDreiecke, normalen } from '../src/avatar/masken';
import { berechneMasken } from '../src/avatar/masken';
import { muskelFeld, Verformer } from '../src/avatar/morph';
import { poseMatrizen } from '../src/avatar/pose';
import { feldStaerken, wachstumsFelder } from '../src/avatar/wachstum';
import { ANZAHL_EINHEITEN, EINHEITEN } from '../src/engine/muskeln';
import { OMEGA_ATHLETISCH } from '../src/engine/simulation';
import { KOERPERFORMEN, MU_START } from '../src/store/profil';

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

// Bei echten Armen läuft die Schulter ohne Absatz in Bizeps und Trizeps über (Vergleich mit Fotos trainierter Männer).
describe.each([['m', rohM, formM], ['w', rohW, formW]])('Oberarm %s', (_, roh, bin) => {
  const daten = entpacke(JSON.parse(roh)), k = daten.koerper, h = verfeinere(k, hautZone(daten)), f = entpackeHautform(puffer(bin), h), hv = new HautVerformer(h), v = new Verformer(k), G = daten.gelenke;
  const S = G['l-shoulder'], E = G['l-elbow'], u = [E[0] - S[0], E[1] - S[1], E[2] - S[2]], L = Math.hypot(...u), mu = new Float32Array(ANZAHL_EINHEITEN).fill(FORM_MU);
  v.setzeFelder(feldStaerken(wachstumsFelder(daten), mu, 0.42)); v.verforme(() => FORM_MU, 0.5, { mu: 0.42, omega: 0.5 }); hv.verforme(v.ruhe, normalen(v.ruhe, gemeinsameDreiecke(k)), f.versatz);
  // mittlerer Halbmesser (mm) auf der Außenseite des linken Arms bei t (0 = Schulter, 1 = Ellbogen)
  const radius = (t: number) => {
    let s = 0, z = 0;
    for (let i = 0; i < h.punkte; i++) {
      const p = [hv.pos[3 * i] - S[0], hv.pos[3 * i + 1] - S[1], hv.pos[3 * i + 2] - S[2]], q = (p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) / (L * L); if (Math.abs(q - t) > 0.03) continue;
      const r = [p[0] - q * u[0], p[1] - q * u[1], p[2] - q * u[2]], l = Math.hypot(...r); if (l > 0.12 || r[0] < 0.3 * l) continue;
      s += l; z++;
    }
    expect(z).toBeGreaterThan(8); return 1000 * s / z;
  };
  test('keine Einschnürung unter der Schulter', () => {
    const R = Array.from({ length: 9 }, (_, i) => radius(0.3 + 0.05 * i)), text = R.map(x => x.toFixed(1)).join(' ');
    // jeder Wert erreicht mindestens 97 % des kleineren der beiden Höchstwerte links und rechts davon
    for (let i = 1; i < R.length - 1; i++) expect(R[i], text).toBeGreaterThan(0.97 * Math.min(Math.max(...R.slice(0, i)), Math.max(...R.slice(i + 1))));
  });
});

// Rücken im App-Zustand (mittlere Körperform, bis »definiert« abgenommen). Fotos trainierter Männer zeigen zwei Säulen neben der
// Wirbelsäule mit einer schmalen Furche dazwischen.
describe('Rücken Mann', () => {
  const daten = entpacke(JSON.parse(rohM)), k = daten.koerper, h = verfeinere(k, hautZone(daten)), f = entpackeHautform(puffer(formM), h), hv = new HautVerformer(h), v = new Verformer(k), G = daten.gelenke;
  const mu = new Float32Array(ANZAHL_EINHEITEN).fill(FORM_MU);
  v.setzeFelder(feldStaerken(wachstumsFelder(daten), mu, MU_START)); v.verforme(() => FORM_MU, OMEGA_ATHLETISCH, { mu: MU_START, omega: KOERPERFORMEN.mittel.omega.m });
  hv.verforme(v.ruhe, normalen(v.ruhe, gemeinsameDreiecke(k)), f.versatz);
  const y0 = G['pelvis'][1], H = G['neck'][1] - y0;
  // Lage der Rückenfläche (mm nach hinten) bei x auf Rumpfhöhe t (0 = Becken, 1 = Hals)
  const tiefe = (t: number, x: number) => { let a = 0, w = 0; for (let i = 0; i < h.punkte; i++) { if (hv.nor[3 * i + 2] > -0.2 || hv.pos[3 * i + 2] > G['pelvis'][2] + 0.02) continue; const e = Math.exp(-((Math.abs(hv.pos[3 * i]) - x) ** 2 + (hv.pos[3 * i + 1] - y0 - t * H) ** 2) / (2 * 0.0045 ** 2)); a -= e * hv.pos[3 * i + 2]; w += e; } return 1000 * a / w; };
  test('Rinne über der Wirbelsäule: überall ähnlich tief und schmal', () => {
    for (const t of [0.24, 0.28, 0.36, 0.45, 0.6, 0.75]) {
      const rinne = Math.max(tiefe(t, 0.015), tiefe(t, 0.03)) - tiefe(t, 0);
      expect(rinne, `Höhe ${t}`).toBeGreaterThan(5); expect(rinne, `Höhe ${t}`).toBeLessThan(15);
      expect(tiefe(t, 0.045) - tiefe(t, 0.02), `breite Mulde auf Höhe ${t}`).toBeLessThan(5);
    }
  });
});

describe('Muskelwerte ohne Lücken', () => {
  const daten = entpacke(JSON.parse(rohM)), k = daten.koerper, zone = hautZone(daten), masken = berechneMasken(k, daten.gelenke), feld = muskelFeld(masken, k, zone), G = daten.gelenke;
  const S = G['l-shoulder'], E = G['l-elbow'], u = [E[0] - S[0], E[1] - S[1], E[2] - S[2]], L2 = u[0] ** 2 + u[1] ** 2 + u[2] ** 2;
  test('trainierter Oberarm: kein Streifen zwischen Schulter und Trizeps bleibt untrainiert', () => {
    const m = feld(new Float32Array(ANZAHL_EINHEITEN).fill(1.08), 0.74); let min = 9, zahl = 0;
    for (let i = 0; i < k.punkte; i++) {
      const p = [Math.abs(k.grund[3 * i]) - S[0], k.grund[3 * i + 1] - S[1], k.grund[3 * i + 2] - S[2]], t = (p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) / L2;
      if (t < 0.15 || t > 0.85 || Math.hypot(p[0] - t * u[0], p[1] - t * u[1], p[2] - t * u[2]) > 0.085) continue;
      zahl++; min = Math.min(min, m[i]);
    }
    expect(zahl).toBeGreaterThan(100); expect(min).toBeGreaterThan(1.0);
  });
  test('ein einzelner trainierter Muskel bleibt auf seine Umgebung begrenzt, Kopf und Hände behalten den Grundwert', () => {
    const e = EINHEITEN.find(x => x.id === 'bizeps' && x.seite === 'L')!, werte = new Float32Array(ANZAHL_EINHEITEN).fill(0.42); werte[e.index] = 1.2;
    const m = feld(werte, 0.42); let max = 0;
    for (let i = 0; i < k.punkte; i++) { max = Math.max(max, m[i]); if (zone[i] >= 1 || k.grund[3 * i] < 0 || k.grund[3 * i + 1] < G['pelvis'][1]) expect(m[i]).toBeCloseTo(0.42, 2); }
    expect(max).toBeGreaterThan(1.0);
  });
});

// Hintere Achselfalte: Auf Fotos geht der Rücken als Schräge in den Arm über. Die Körperform hat dort eine Stufe mit einem Tal davor.
describe('Übergang vom Rücken in den Arm', () => {
  const daten = entpacke(JSON.parse(rohM)), k = daten.koerper, h = verfeinere(k, hautZone(daten)), f = entpackeHautform(puffer(formM), h), hv = new HautVerformer(h), v = new Verformer(k), S = daten.gelenke['l-shoulder'];
  const mu = new Float32Array(ANZAHL_EINHEITEN).fill(FORM_MU);
  v.setzePose(daten.haut, poseMatrizen(daten.skelett!)); v.setzeFelder(feldStaerken(wachstumsFelder(daten), mu, MU_START)); v.verforme(() => FORM_MU, OMEGA_ATHLETISCH, { mu: MU_START, omega: KOERPERFORMEN.mittel.omega.m });
  // hinterste Hautfläche (cm nach hinten) an der Stelle (x, y), von hinten gesehen
  const hinten = (x: number, y: number) => {
    const P = hv.pos, T = h.dreieckeG; let z = Infinity;
    for (let t = 0; t < T.length; t += 3) {
      const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]], det = (P[b + 1] - P[c + 1]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 1] - P[c + 1]); if (Math.abs(det) < 1e-12) continue;
      const u = ((P[b + 1] - P[c + 1]) * (x - P[c]) + (P[c] - P[b]) * (y - P[c + 1])) / det, w = ((P[c + 1] - P[a + 1]) * (x - P[c]) + (P[a] - P[c]) * (y - P[c + 1])) / det; if (u < 0 || w < 0 || u + w > 1) continue;
      z = Math.min(z, u * P[a + 2] + w * P[b + 2] + (1 - u - w) * P[c + 2]);
    }
    return -100 * z;
  };
  test('kein Tal zwischen Latissimus und Arm, die Fläche fällt gleichmäßig ab', () => {
    hv.verforme(v.pos, v.nor, f.versatz, { nr: f.nr, weg: f.weg, staerke: new Float32Array(h.punkte).fill(1) });
    for (const d of [0.09, 0.12, 0.145]) {
      const y = S[1] - d, lat = hinten(0.146, y), arm = hinten(0.216, y), tiefste = Math.min(...[0.16, 0.168, 0.176, 0.184, 0.192].map((x, q) => hinten(x, y) - (lat + (arm - lat) * [0.2, 0.31, 0.43, 0.54, 0.66][q])));
      expect(tiefste, `${100 * d} cm unter der Schulter`).toBeGreaterThan(-0.9);
    }
  });
  test('freie Verschiebung betrifft nur die Achselgegend und bleibt klein', () => {
    expect(f.nr.length).toBeGreaterThan(300); expect(f.nr.length).toBeLessThan(4000);
    for (let q = 0; q < f.nr.length; q++) { const i = f.nr[q]; expect(i).toBeLessThan(h.punkte); expect(Math.hypot(f.weg[3 * q], f.weg[3 * q + 1], f.weg[3 * q + 2])).toBeLessThan(0.034); }
  });
});
