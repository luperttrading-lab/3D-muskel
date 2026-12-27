// Prüft die Körperform: Muskelzuwachs bleibt sichtbar, auch wenn gleichzeitig Fett abgebaut wird.
import { describe, expect, test } from 'vitest';
import { entpacke } from '../src/avatar/daten';
import { Verformer, beinFelder, breitenFeld } from '../src/avatar/morph';
import { hautZone } from '../src/avatar/hautzone';
import { wachstumsFelder } from '../src/avatar/wachstum';
import roh from '../public/modelle/koerper-m.json?raw';

const daten = entpacke(JSON.parse(roh));
const G = daten.gelenke, n = daten.koerper.punkte;
const START = { mu: 0.42, omega: 0.76 };

// Mittlerer Abstand der Oberarmpunkte von der Armachse (Schulter → Ellbogen), in der Armmitte
function oberarmRadius(P: Float32Array) {
  const a = G['l-shoulder'], b = G['l-elbow'], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(u[0], u[1], u[2]);
  let s = 0, k = 0;
  for (let i = 0; i < n; i++) {
    const d = [P[3 * i] - a[0], P[3 * i + 1] - a[1], P[3 * i + 2] - a[2]];
    const t = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / (l * l);
    if (t < 0.45 || t > 0.65) continue;
    const r = Math.hypot(d[0] - u[0] * t, d[1] - u[1] * t, d[2] - u[2] * t);
    if (r < 0.08) { s += r; k++; }
  }
  return s / k;
}
// halbe Taillenbreite auf Nabelhöhe
function taille(P: Float32Array) {
  const y = G['pelvis'][1] + 0.12;
  let m = 0;
  for (let i = 0; i < n; i++) if (Math.abs(P[3 * i + 1] - y) < 0.01 && Math.abs(P[3 * i]) < 0.2) m = Math.max(m, Math.abs(P[3 * i]));
  return m;
}
const form = (mu: number, omega: number, bezug?: { mu: number; omega: number }) => {
  const v = new Verformer(daten.koerper);
  v.verforme(() => mu, omega, bezug);
  return v.ruhe.slice();
};

describe('Muskel und Fett getrennt', () => {
  test('ohne Fettänderung ist die getrennte Rechnung identisch', () => {
    const a = form(1.05, 0.76), b = form(1.05, 0.76, START);
    let max = 0;
    for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
    expect(max).toBeLessThan(1e-6);
  });

  test('Training mit Fettabbau: Oberarm dicker als am Start, Taille schmaler', () => {
    const start = form(START.mu, START.omega), nachher = form(1.05, 0.5, START);
    expect(oberarmRadius(nachher)).toBeGreaterThan(oberarmRadius(start) * 1.08);
    expect(taille(nachher)).toBeLessThan(taille(start) * 0.95);
  });

  test('ohne Trennung frisst der Fettabbau den Muskelzuwachs (der behobene Fehler)', () => {
    const start = form(START.mu, START.omega), alt = form(1.05, 0.5);
    expect(oberarmRadius(alt)).toBeLessThan(oberarmRadius(start) * 1.03);
  });
});

describe('V-Form', () => {
  const feld = breitenFeld(daten.koerper, daten.gelenke, daten.haut, daten.skelett);
  const yB = G['pelvis'][1], H = G['neck'][1] - yB;
  const breite = (P: Float32Array, v: number) => {
    let m = 0;
    for (let i = 0; i < n; i++) if (Math.abs((P[3 * i + 1] - yB) / H - v) < 0.015 && Math.abs(P[3 * i]) < 0.24) m = Math.max(m, Math.abs(P[3 * i]));
    return m;
  };
  const mitBreite = (mu: number, b: number) => {
    const v = new Verformer(daten.koerper);
    v.setzeBreite(feld, b, b);
    v.verforme(() => mu, START.omega, START);
    return v.ruhe.slice();
  };
  test('trainierter Oberkörper: Brustkorb deutlich breiter, Taille kaum', () => {
    const start = mitBreite(START.mu, 0), nachher = mitBreite(1.05, 0.7);
    expect(breite(nachher, 0.55)).toBeGreaterThan(breite(start, 0.55) * 1.15);
    expect(breite(nachher, 0.2)).toBeLessThan(breite(start, 0.2) * 1.05);
  });
  test('ohne Breite keine Änderung, Kopf bleibt immer gleich', () => {
    const a = form(1.05, 0.76, START), b = mitBreite(1.05, 0), c = mitBreite(1.05, 1);
    let max = 0, kopf = 0;
    for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
    for (let i = 0; i < n; i++) if (a[3 * i + 1] > G['head'][1]) kopf = Math.max(kopf, Math.abs(a[3 * i] - c[3 * i]), Math.abs(a[3 * i + 2] - c[3 * i + 2]));
    expect(max).toBeLessThan(1e-6);
    expect(kopf).toBeLessThan(1e-6);
  });
});

describe('Beine wachsen mit', () => {
  const bf = beinFelder(daten.koerper, daten.gelenke);
  // mittlerer Radius um die Gliedachse bei Anteil t
  const radius = (P: Float32Array, a: number[], b: number[], t0: number) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = u[0] ** 2 + u[1] ** 2 + u[2] ** 2;
    let s = 0, k = 0;
    for (let i = 0; i < n; i++) {
      if (P[3 * i] < 0.005) continue;
      const d = [P[3 * i] - a[0], P[3 * i + 1] - a[1], P[3 * i + 2] - a[2]], t = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / l2;
      if (Math.abs(t - t0) > 0.03) continue;
      const r = Math.hypot(d[0] - u[0] * t, d[1] - u[1] * t, d[2] - u[2] * t);
      if (r < 0.13) { s += r; k++; }
    }
    return s / k;
  };
  const bein = (mu: number, omega: number, b: number) => {
    const v = new Verformer(daten.koerper);
    v.setzeFelder([bf.oberschenkel, bf.wade, bf.gesaess].map(feld => ({ feld, L: b, R: b })));
    v.verforme(() => mu, omega, START);
    return v.ruhe.slice();
  };
  test('ein Jahr Training mit Fettabbau: Oberschenkel und Wade dicker als am Start', () => {
    const start = bein(START.mu, START.omega, 0), nachher = bein(1.05, 0.5, 0.7);
    expect(radius(nachher, G['l-upper-leg'], G['l-knee'], 0.5)).toBeGreaterThan(radius(start, G['l-upper-leg'], G['l-knee'], 0.5) * 1.05);
    expect(radius(nachher, G['l-knee'], G['l-ankle'], 0.3)).toBeGreaterThan(radius(start, G['l-knee'], G['l-ankle'], 0.3) * 1.05);
  });
});

describe('Oberarm wächst mit', () => {
  const feld = beinFelder(daten.koerper, daten.gelenke).oberarm;
  const arm = (mu: number, omega: number, k: number) => { const v = new Verformer(daten.koerper); v.setzeFelder([{ feld, L: k, R: k }]); v.verforme(() => mu, omega, START); return v.ruhe.slice(); };
  test('ein Jahr Training mit Fettabbau: Oberarm mindestens 8 % dicker als am Start', () => {
    expect(oberarmRadius(arm(1.05, 0.5, 0.7))).toBeGreaterThan(oberarmRadius(arm(START.mu, START.omega, 0)) * 1.08);
  });
  test('das Feld bewegt die Brustwand nicht', () => {
    for (let i = 0; i < n; i++) if (Math.abs(daten.koerper.grund[3 * i]) < G['l-shoulder'][0] * 0.8) expect(Math.hypot(feld.d[3 * i], feld.d[3 * i + 1], feld.d[3 * i + 2])).toBeLessThan(0.001);
  });
});

describe('Hals wächst mit', () => {
  const feld = wachstumsFelder(daten)[5], a = G['neck'], b = G['head'], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = u[0] ** 2 + u[1] ** 2 + u[2] ** 2;
  const mit = (staerke: number) => { const v = new Verformer(daten.koerper); v.setzeFelder([{ feld, L: staerke, R: staerke }]); v.verforme(() => 1.2, 0.5); return v.ruhe.slice(); };
  // mittlerer Abstand von der Halsachse im unteren Halsdrittel
  const radius = (P: Float32Array) => {
    let s = 0, k = 0;
    for (let i = 0; i < n; i++) {
      const d = [P[3 * i] - a[0], P[3 * i + 1] - a[1], P[3 * i + 2] - a[2]], t = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / l2;
      if (t < 0 || t > 0.3) continue;
      const r = Math.hypot(d[0] - u[0] * t, d[1] - u[1] * t, d[2] - u[2] * t);
      if (r < 0.085) { s += r; k++; }
    }
    return s / k;
  };
  test('voll trainierter Nacken: Hals mindestens 10 % dicker', () => {
    expect(radius(mit(1))).toBeGreaterThan(radius(mit(0)) * 1.1);
  });
  test('Gesicht und Schädel bleiben unverändert', () => {
    const zone = hautZone(daten); let max = 0, zahl = 0;
    for (let i = 0; i < n; i++) if (zone[i] > 0.9) { zahl++; max = Math.max(max, Math.hypot(feld.d[3 * i], feld.d[3 * i + 1], feld.d[3 * i + 2])); }
    expect(zahl).toBeGreaterThan(3000); expect(max).toBeLessThan(0.0008);
  });
});
