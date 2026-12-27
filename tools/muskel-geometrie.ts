// Geometrie-Werkzeuge für den Muskel-Bäcker (tools/muskel-kern.ts): Netze lesen, verschweißen, vereinfachen, glätten,
// Strahlen schießen. Alles in Metern, y nach oben, z nach vorn, x zur linken Körperseite.

import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

export type V3 = [number, number, number];
export interface Netz { P: Float64Array; T: Uint32Array }

export const klemme = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const glatt = (a: number, b: number, x: number) => { const t = klemme((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3, s = 1): V3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const laenge = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = laenge(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const punkt = (P: ArrayLike<number>, i: number): V3 => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];

// OBJ aus BodyParts3D: Millimeter, z nach oben, y nach hinten → Meter, y nach oben, z nach vorn
export function leseObj(pfad: string): Netz {
  const P: number[] = [], T: number[] = [];
  for (const l of fs.readFileSync(pfad, 'utf8').split('\n')) {
    if (l.startsWith('v ')) { const [, x, y, z] = l.split(/\s+/); P.push(+x / 1000, +z / 1000, -y / 1000); }
    else if (l.startsWith('f ')) {
      const e = l.trim().split(/\s+/).slice(1).map(s => parseInt(s, 10) - 1);
      for (let k = 2; k < e.length; k++) T.push(e[0], e[k - 1], e[k]);
    }
  }
  return { P: Float64Array.from(P), T: Uint32Array.from(T) };
}

export function verschweisse(n: Netz, eps = 2e-5): Netz {
  const karte = new Map<string, number>(), neu: number[] = [], idx = new Uint32Array(n.P.length / 3);
  for (let i = 0; i < idx.length; i++) {
    const k = `${Math.round(n.P[3 * i] / eps)},${Math.round(n.P[3 * i + 1] / eps)},${Math.round(n.P[3 * i + 2] / eps)}`;
    let j = karte.get(k);
    if (j === undefined) { j = neu.length / 3; karte.set(k, j); neu.push(n.P[3 * i], n.P[3 * i + 1], n.P[3 * i + 2]); }
    idx[i] = j;
  }
  const T: number[] = [];
  for (let t = 0; t < n.T.length; t += 3) {
    const a = idx[n.T[t]], b = idx[n.T[t + 1]], c = idx[n.T[t + 2]];
    if (a !== b && b !== c && a !== c) T.push(a, b, c);
  }
  return { P: Float64Array.from(neu), T: Uint32Array.from(T) };
}

// Unbenutzte Punkte entfernen; alt[neu] = alter Index
export function verdichte(n: Netz): { netz: Netz; alt: Uint32Array } {
  const idx = new Int32Array(n.P.length / 3).fill(-1), alt: number[] = [], T = new Uint32Array(n.T.length);
  for (let k = 0; k < n.T.length; k++) { const i = n.T[k]; if (idx[i] < 0) { idx[i] = alt.length; alt.push(i); } T[k] = idx[i]; }
  const P = new Float64Array(alt.length * 3);
  alt.forEach((i, j) => { P[3 * j] = n.P[3 * i]; P[3 * j + 1] = n.P[3 * i + 1]; P[3 * j + 2] = n.P[3 * i + 2]; });
  return { netz: { P, T }, alt: Uint32Array.from(alt) };
}

export async function bereit() { await MeshoptSimplifier.ready; }
// Kantenreduktion auf höchstens zielDreiecke, Abweichung höchstens fehler (Meter)
export function vereinfache(n: Netz, zielDreiecke: number, fehler: number, randFest = false): Netz {
  const ziel = Math.floor(zielDreiecke) * 3;
  if (n.T.length <= ziel) return n;
  const [T] = MeshoptSimplifier.simplify(n.T, Float32Array.from(n.P), 3, ziel, fehler, randFest ? ['ErrorAbsolute', 'LockBorder'] : ['ErrorAbsolute']);
  return verdichte({ P: n.P, T: Uint32Array.from(T) }).netz;
}

export function nachbarn(n: Netz): number[][] {
  const m: Set<number>[] = Array.from({ length: n.P.length / 3 }, () => new Set());
  for (let t = 0; t < n.T.length; t += 3) for (let k = 0; k < 3; k++) { const a = n.T[t + k], b = n.T[t + (k + 1) % 3]; m[a].add(b); m[b].add(a); }
  return m.map(s => [...s]);
}
export function normalenVon(P: ArrayLike<number>, T: ArrayLike<number>): Float64Array {
  const N = new Float64Array(P.length);
  for (let t = 0; t < T.length; t += 3) {
    const a = punkt(P, T[t]), b = punkt(P, T[t + 1]), c = punkt(P, T[t + 2]), n = cross(sub(b, a), sub(c, a));
    for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) N[3 * T[t + k] + d] += n[d];
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

// Kugel durch eine Punktwolke (kleinste Quadrate) – für Hüft- und Schulterkopf
export function kugel(p: V3[]): { m: V3; r: number } {
  const A = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]);
  for (const [x, y, z] of p) { const v = [x, y, z, 1], b = x * x + y * y + z * z; for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += v[i] * v[j]; A[i][4] += v[i] * b; } }
  for (let i = 0; i < 4; i++) {
    let q = i; for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[q][i])) q = r;
    [A[i], A[q]] = [A[q], A[i]];
    for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 5; c++) A[r][c] -= f * A[i][c]; }
  }
  const s = A.map((z, i) => z[4] / z[i]), m: V3 = [s[0] / 2, s[1] / 2, s[2] / 2];
  return { m, r: Math.sqrt(s[3] + dot(m, m)) };
}

// Hüllkörper-Baum für Strahltests
export class Strahlbaum {
  private readonly kasten: Float32Array; private readonly links: Int32Array; private readonly anzahl: Int32Array; private readonly folge: Uint32Array;
  private n = 0;
  readonly E: Float32Array;          // je Dreieck: Ecke a, Kante ab, Kante ac
  dreieck = -1;                      // zuletzt getroffenes Dreieck
  constructor(P: ArrayLike<number>, T: ArrayLike<number>) {
    const nt = T.length / 3;
    this.E = new Float32Array(9 * nt); this.folge = new Uint32Array(nt);
    const mitte = new Float32Array(3 * nt), lo = new Float32Array(3 * nt), hi = new Float32Array(3 * nt);
    for (let t = 0; t < nt; t++) {
      this.folge[t] = t;
      const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
      for (let k = 0; k < 3; k++) {
        this.E[9 * t + k] = P[a + k]; this.E[9 * t + 3 + k] = P[b + k] - P[a + k]; this.E[9 * t + 6 + k] = P[c + k] - P[a + k];
        lo[3 * t + k] = Math.min(P[a + k], P[b + k], P[c + k]); hi[3 * t + k] = Math.max(P[a + k], P[b + k], P[c + k]);
        mitte[3 * t + k] = (lo[3 * t + k] + hi[3 * t + k]) / 2;
      }
    }
    this.kasten = new Float32Array(12 * nt + 12); this.links = new Int32Array(2 * nt + 2); this.anzahl = new Int32Array(2 * nt + 2);
    const baue = (von: number, bis: number): number => {
      const id = this.n++; const o = 6 * id;
      for (let k = 0; k < 3; k++) { this.kasten[o + k] = Infinity; this.kasten[o + 3 + k] = -Infinity; }
      for (let i = von; i < bis; i++) { const t = 3 * this.folge[i]; for (let k = 0; k < 3; k++) { if (lo[t + k] < this.kasten[o + k]) this.kasten[o + k] = lo[t + k]; if (hi[t + k] > this.kasten[o + 3 + k]) this.kasten[o + 3 + k] = hi[t + k]; } }
      if (bis - von <= 4) { this.links[id] = von; this.anzahl[id] = bis - von; return id; }
      let ax = 0, w = -1; for (let k = 0; k < 3; k++) { const d = this.kasten[o + 3 + k] - this.kasten[o + k]; if (d > w) { w = d; ax = k; } }
      const teil = this.folge.subarray(von, bis).sort((a, b) => mitte[3 * a + ax] - mitte[3 * b + ax]); void teil;
      const m = (von + bis) >> 1;
      baue(von, m); const r = baue(m, bis);     // linkes Kind liegt immer bei id + 1
      this.links[id] = r; this.anzahl[id] = 0;
      return id;
    };
    if (nt) baue(0, nt);
  }
  private readonly stapel = new Int32Array(128);
  // Abstand zum nächsten Treffer in (min, max), sonst Infinity. beliebig: erster Treffer reicht (Verdeckung);
  // vorn: nur Flächen, die dem Strahl entgegenblicken
  strahl(o: V3, d: V3, max = Infinity, min = 1e-5, beliebig = false, vorn = false): number {
    const { kasten: K, links: L, anzahl: A, E, folge, stapel } = this;
    const ix = 1 / (d[0] || 1e-12), iy = 1 / (d[1] || 1e-12), iz = 1 / (d[2] || 1e-12);
    let best = max, sp = 0; this.dreieck = -1;
    if (!this.n) return Infinity;
    stapel[sp++] = 0;
    while (sp) {
      const id = stapel[--sp], k = 6 * id;
      const x1 = (K[k] - o[0]) * ix, x2 = (K[k + 3] - o[0]) * ix, y1 = (K[k + 1] - o[1]) * iy, y2 = (K[k + 4] - o[1]) * iy, z1 = (K[k + 2] - o[2]) * iz, z2 = (K[k + 5] - o[2]) * iz;
      const a = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)), b = Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
      if (b < Math.max(a, 0) || a > best) continue;
      if (!A[id]) { stapel[sp++] = L[id]; stapel[sp++] = id + 1; continue; }
      for (let i = L[id]; i < L[id] + A[id]; i++) {
        const t = 9 * folge[i], e1x = E[t + 3], e1y = E[t + 4], e1z = E[t + 5], e2x = E[t + 6], e2y = E[t + 7], e2z = E[t + 8];
        const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (vorn ? det < 1e-14 : Math.abs(det) < 1e-14) continue;
        const inv = 1 / det, sx = o[0] - E[t], sy = o[1] - E[t + 1], sz = o[2] - E[t + 2], u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const w = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (w > min && w < best) { best = w; this.dreieck = folge[i]; if (beliebig) return w; }
      }
    }
    return this.dreieck < 0 ? Infinity : best;
  }
}

// Gitter für die nächsten Punkte
export class Punktgitter {
  private readonly z = new Map<number, number[]>();
  constructor(private readonly P: ArrayLike<number>, private readonly wahl: number[], private readonly w = 0.02) {
    for (const i of wahl) { const k = this.k(this.c(P[3 * i]), this.c(P[3 * i + 1]), this.c(P[3 * i + 2])); const l = this.z.get(k); if (l) l.push(i); else this.z.set(k, [i]); }
  }
  private c(x: number) { return Math.floor(x / this.w) + 512; }
  private k(a: number, b: number, c: number) { return (a * 1024 + b) * 1024 + c; }
  naechste(p: V3, anzahl: number): { i: number; d: number }[] {
    const a = this.c(p[0]), b = this.c(p[1]), c = this.c(p[2]);
    let r = 1, liste: { i: number; d: number }[] = [];
    for (; r < 40; r = r < 4 ? r + 1 : r * 2) {
      liste = [];
      for (let x = a - r; x <= a + r; x++) for (let y = b - r; y <= b + r; y++) for (let z = c - r; z <= c + r; z++) {
        const l = this.z.get(this.k(x, y, z)); if (!l) continue;
        for (const i of l) { const d = Math.hypot(this.P[3 * i] - p[0], this.P[3 * i + 1] - p[1], this.P[3 * i + 2] - p[2]); if (d <= r * this.w) liste.push({ i, d }); }
      }
      if (liste.length >= anzahl) break;
    }
    liste.sort((x, y) => x.d - y.d);
    return liste.slice(0, anzahl);
  }
}

export const halbkugel = (n: number): V3[] => Array.from({ length: n }, (_, k) => { const r = Math.sqrt((k + 0.5) / n), f = k * 2.399963229728653; return [r * Math.cos(f), r * Math.sin(f), Math.sqrt(1 - r * r)] as V3; });
export function basis(n: V3): [V3, V3] { const t = norm(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])); return [t, cross(n, t)]; }

// Netz entlang der Linie wert = 0 zerschneiden: [Teil mit wert < 0, Teil mit wert > 0], die Schnittkante ist in beiden gleich
export function zerschneide(n: Netz, wert: ArrayLike<number>): [Netz, Netz] {
  const P = Array.from(n.P), W = Array.from(wert).map(w => (Math.abs(w) < 1e-6 ? 1e-6 : w)), schnitt = new Map<string, number>(), A: number[] = [], B: number[] = [];
  const kante = (a: number, b: number) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`; let i = schnitt.get(k);
    if (i === undefined) { const t = W[a] / (W[a] - W[b]); i = P.length / 3; for (let d = 0; d < 3; d++) P.push(mix(P[3 * a + d], P[3 * b + d], t)); schnitt.set(k, i); }
    return i;
  };
  for (let t = 0; t < n.T.length; t += 3) {
    const e = [n.T[t], n.T[t + 1], n.T[t + 2]], neg = e.filter(i => W[i] < 0).length;
    if (neg === 3) { A.push(...e); continue; }
    if (neg === 0) { B.push(...e); continue; }
    const allein = neg === 1 ? e.findIndex(i => W[i] < 0) : e.findIndex(i => W[i] > 0), a = e[allein], b = e[(allein + 1) % 3], c = e[(allein + 2) % 3], ab = kante(a, b), ac = kante(a, c);
    const [eins, zwei] = neg === 1 ? [A, B] : [B, A];
    eins.push(a, ab, ac); zwei.push(ab, b, c, ab, c, ac);
  }
  const neu = Float64Array.from(P);
  return [verdichte({ P: neu, T: Uint32Array.from(A) }).netz, verdichte({ P: neu, T: Uint32Array.from(B) }).netz];
}

// Randpunkte (Kanten mit nur einem Dreieck)
export function randPunkte(n: Netz): Uint8Array {
  const z = new Map<string, number>(), r = new Uint8Array(n.P.length / 3);
  for (let t = 0; t < n.T.length; t += 3) for (let k = 0; k < 3; k++) { const a = n.T[t + k], b = n.T[t + (k + 1) % 3], s = a < b ? `${a},${b}` : `${b},${a}`; z.set(s, (z.get(s) ?? 0) + 1); }
  for (const [s, c] of z) if (c === 1) { const [a, b] = s.split(',').map(Number); r[a] = r[b] = 1; }
  return r;
}

// Glätten ohne Schrumpfen (Taubin); stark(i) = 0 hält den Punkt fest
export function glaette(n: Netz, runden: number, stark: (i: number) => number) {
  const nb = nachbarn(n);
  for (let r = 0; r < 2 * runden; r++) {
    const f = r % 2 ? -0.53 : 0.5, Q = n.P.slice();
    nb.forEach((l, i) => { const s = stark(i); if (!s || !l.length) return; for (let k = 0; k < 3; k++) { let m = 0; for (const j of l) m += Q[3 * j + k]; n.P[3 * i + k] = Q[3 * i + k] + s * f * (m / l.length - Q[3 * i + k]); } });
  }
}
