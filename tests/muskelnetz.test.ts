// Prüft das Muskelmodell mit echten Formen: Aufbau der Dateien, Symmetrie, Wachstum, Rechenzeit.
import { describe, expect, test } from 'vitest';
import { entpacke, type Geschlecht } from '../src/avatar/daten';
import { Verformer } from '../src/avatar/morph';
import { entpackeMuskeln, MuskelVerformer } from '../src/avatar/muskelnetz';
import { LOCKER, poseMatrizen } from '../src/avatar/pose';
import { ANZAHL_EINHEITEN, einheitIndex } from '../src/engine/muskeln';
import koerperM from '../public/modelle/koerper-m.json?raw';
import koerperW from '../public/modelle/koerper-w.json?raw';
import muskelnM from '../public/modelle/muskeln-m.bin?inline';
import muskelnW from '../public/modelle/muskeln-w.bin?inline';

const lade = (g: Geschlecht) => {
  const roh = atob((g === 'm' ? muskelnM : muskelnW).split('base64,')[1]);
  return { netz: entpackeMuskeln(Uint8Array.from(roh, c => c.charCodeAt(0)).buffer), daten: entpacke(JSON.parse(g === 'm' ? koerperM : koerperW)) };
};
// Dicke des Muskelbauchs: mittlerer Abstand vom Schwerpunkt quer zur Längsachse, im mittleren Fünftel der Länge. Achse und
// Punktauswahl kommen aus der Ruhelage und bleiben fest, sonst misst man wandernde Ausschnitte statt Wachstum
function bauchmesser(R: Float32Array, einheit: Uint8Array, e: number) {
  const idx: number[] = [], m = [0, 0, 0]; einheit.forEach((x, i) => { if (x === e) idx.push(i); });
  for (const i of idx) for (let k = 0; k < 3; k++) m[k] += R[3 * i + k] / idx.length;
  const lage = (i: number, u: number[]) => [0, 1, 2].reduce((s, k) => s + (R[3 * i + k] - m[k]) * u[k], 0);
  let u = [0, 1, 0.05]; for (let r = 0; r < 80; r++) { const q = [0, 0, 0]; for (const i of idx) { const w = lage(i, u); for (let k = 0; k < 3; k++) q[k] += w * (R[3 * i + k] - m[k]); } const l = Math.hypot(q[0], q[1], q[2]); u = q.map(x => x / l); }
  const h = idx.map(i => lage(i, u)), lo = h.reduce((a, b) => Math.min(a, b)), hi = h.reduce((a, b) => Math.max(a, b)), mitte = idx.filter((_, q) => h[q] > lo + 0.4 * (hi - lo) && h[q] < lo + 0.6 * (hi - lo));
  return (P: Float32Array) => {
    const c = [0, 0, 0]; for (const i of mitte) for (let k = 0; k < 3; k++) c[k] += P[3 * i + k] / mitte.length;
    let s = 0; for (const i of mitte) { const d = [0, 1, 2].map(k => P[3 * i + k] - c[k]), w = d[0] * u[0] + d[1] * u[1] + d[2] * u[2]; s += Math.hypot(d[0] - w * u[0], d[1] - w * u[1], d[2] - w * u[2]); }
    return s / mitte.length;
  };
}

describe.each(['m', 'w'] as const)('Muskelmodell %s', g => {
  const { netz, daten } = lade(g), M = poseMatrizen(daten.skelett!, LOCKER, 1), koerper = new Verformer(daten.koerper), v = new MuskelVerformer(netz, daten, M);
  koerper.setzePose(daten.haut, M);
  const stelle = (mu: number) => { koerper.verforme(() => mu, netz.bindung.omega); v.verforme(koerper.pos, new Float32Array(ANZAHL_EINHEITEN).fill(mu)); return v.pos.slice(); };

  test('Indizes, Gewichte und Einheiten sind gültig', () => {
    expect(netz.punkte).toBeGreaterThan(30000);
    expect(netz.dreiecke.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(netz.punkte);
    expect(netz.nr.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(daten.koerper.punkte);
    expect(netz.einheit.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(ANZAHL_EINHEITEN);
    for (let i = 0; i < netz.punkte; i += 97) { let s = 0; for (let k = 0; k < 4; k++) s += netz.gew[4 * i + k]; expect(s).toBeCloseTo(1, 4); }
  });
  test('alle großen Muskeln sind auf beiden Seiten vorhanden, links liegt bei x > 0', () => {
    for (const id of ['brust_u', 'delt_v', 'delt_s', 'delt_h', 'lat', 'trapez_o', 'trapez_m', 'bizeps', 'trizeps', 'bauch_s', 'serratus', 'glut_max', 'rect_fem', 'vast_lat', 'vast_med', 'hamstrings', 'gastro', 'soleus', 'tibialis', 'sartorius'])
      for (const seite of ['L', 'R'] as const) {
        const e = einheitIndex(id, seite); let n = 0, x = 0;
        for (let i = 0; i < netz.punkte; i++) if (netz.einheit[i] === e) { n++; x += netz.ruhe[3 * i]; }
        expect(n, `${id} ${seite}`).toBeGreaterThan(50);
        expect(Math.sign(x)).toBe(seite === 'L' ? 1 : -1);
      }
  });
  test('im Bindungszustand liegt jeder Punkt auf der Ruhelage', () => {
    const P = stelle(netz.bindung.mu); let max = 0;
    for (let i = 0; i < P.length; i++) max = Math.max(max, Math.abs(P[i] - netz.ruhe[i]));
    expect(max).toBeLessThan(1e-5);
  });
  test('Muskeln werden mit dem Training dicker, Schritt für Schritt', () => {
    const stufen = [0.42, 0.8, 1.2].map(stelle);
    for (const id of ['bizeps', 'trizeps', 'rect_fem', 'vast_lat', 'delt_s']) {
      const [a, b, c] = stufen.map(bauchmesser(netz.ruhe, netz.einheit, einheitIndex(id, 'L')));
      expect(b, id).toBeGreaterThan(a); expect(c, id).toBeGreaterThan(b * 1.03);
    }
  });
  // Hub entlang der Ruhenormalen: dickstes Viertel des Muskels gegen dünnstes Viertel (Muskelbauch gegen Rand)
  const woelbung = (id: string, mu: number) => {
    const R = stelle(netz.bindung.mu), N = v.nor.slice(), P = stelle(mu), e = einheitIndex(id, 'L'), l: { d: number; h: number }[] = [];
    for (let i = 0; i < netz.punkte; i++) if (netz.einheit[i] === e && netz.art[4 * i] > 200) l.push({ d: netz.bauch[i], h: 1000 * [0, 1, 2].reduce((s, k) => s + (P[3 * i + k] - R[3 * i + k]) * N[3 * i + k], 0) });
    l.sort((a, b) => a.d - b.d); const m = (a: typeof l) => a.reduce((s, x) => s + x.h, 0) / a.length, q = Math.floor(l.length / 4);
    return m(l.slice(-q)) - m(l.slice(0, q));
  };
  test('flache Muskeln bekommen mit dem Training sichtbares Volumen (mm Wölbung bei μ = 1,2)', () => {
    const w = Object.fromEntries(['brust_u', 'brust_o', 'delt_v', 'delt_s', 'trapez_o', 'lat', 'glut_max', 'bizeps'].map(id => [id, woelbung(id, 1.2)]));
    const alle = JSON.stringify(Object.fromEntries(Object.entries(w).map(([id, x]) => [id, +x.toFixed(1)])));
    for (const [id, mm] of [['brust_u', 8], ['brust_o', 3], ['delt_v', 3.5], ['trapez_o', 3], ['lat', 2], ['glut_max', 4]] as const) expect(w[id], `${id} in ${alle}`).toBeGreaterThan(mm);
    // nichts Unförmiges: höchstens 2 cm
    for (const [id, x] of Object.entries(w)) expect(x, id).toBeLessThan(20);
  });
  test('beim Untrainierten stülpt sich das Sehnenband am Oberschenkel nicht um', () => {
    const P = stelle(0.42), R = netz.ruhe, T = netz.dreiecke; let falsch = 0, zahl = 0;
    const normale = (Q: Float32Array, t: number) => { const [a, b, c] = [3 * T[t], 3 * T[t + 1], 3 * T[t + 2]], u = [0, 1, 2].map(k => Q[b + k] - Q[a + k]), w = [0, 1, 2].map(k => Q[c + k] - Q[a + k]); return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; };
    for (let t = 0; t < T.length; t += 3) { if (!netz.einheit[T[t]] || netz.art[4 * T[t]] !== 128) continue; zahl++; const n0 = normale(R, t), n1 = normale(P, t); if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0) falsch++; }
    expect(zahl).toBeGreaterThan(500); expect(falsch / zahl).toBeLessThan(0.01);
  });
  test('eine Verformung ist schnell genug für die Animation', () => {
    stelle(0.5); const t0 = performance.now(); for (let k = 0; k < 10; k++) v.verforme(koerper.pos, new Float32Array(ANZAHL_EINHEITEN).fill(0.6));
    const ms = (performance.now() - t0) / 10; 
    expect(ms, `${ms.toFixed(1)} ms`).toBeLessThan(60);
  });
});
