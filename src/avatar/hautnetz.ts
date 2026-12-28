// Feines Hautnetz: Das Körpernetz hat an Rumpf und Gliedern Kanten von 2 bis 5 cm – zu grob für Brustkante, Schulterrundung
// oder Bizeps. Hier wird es dort auf rund 1 cm unterteilt (Kopf, Hände, Füße sind schon fein) und die Haut über die Muskeln
// gespannt: Versatz je Punkt entlang der Normalen, gebacken aus dem trainierten Muskelmodell (public/modelle/hautform-<m|w>.bin,
// erzeugt von tools/muskel-backen.mjs).
import type { FormNetz, Geschlecht } from './daten';
import { normalen } from './masken';

export interface HautNetz {
  punkte: number; basis: number;            // gemeinsame Punkte gesamt / davon Punkte des Körpernetzes (gleiche Nummern)
  kanten: Uint32Array;                      // je neuem Punkt die zwei Elternpunkte (immer mit kleinerer Nummer)
  uvPunkte: number; uvBasis: number;        // dasselbe für die UV-Punkte
  uvKanten: Uint32Array;
  quelle: Uint32Array;                      // UV-Punkt → gemeinsamer Punkt
  uv: Float32Array;
  dreiecke: Uint32Array;                    // auf UV-Punkte
  dreieckeG: Uint32Array;                   // auf gemeinsame Punkte
}

export const KANTE_MAX = 0.012;

// zone: 1 = Kopf, Hände, Füße (bleiben unverändert). Jede Kante über KANTE_MAX wird halbiert, höchstens »stufen« Mal.
export function verfeinere(netz: FormNetz, zone: ArrayLike<number>, stufen = 2): HautNetz {
  const P: number[] = Array.from(netz.grund), Z: number[] = Array.from(zone), Q: number[] = Array.from(netz.quelle), UV: number[] = Array.from(netz.uv);
  const kanten: number[] = [], uvKanten: number[] = [];
  let T: number[] = Array.from(netz.dreiecke);
  for (let s = 0; s < stufen; s++) {
    const mitteG = new Map<number, number>(), mitteUV = new Map<number, number>(), neu: number[] = [];
    const teile = (u: number, v: number): number => {      // UV-Nummer der Kantenmitte, −1 = Kante bleibt
      const a = Math.min(Q[u], Q[v]), b = Math.max(Q[u], Q[v]);
      if (Z[a] >= 0.5 && Z[b] >= 0.5) return -1;
      if (Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]) <= KANTE_MAX) return -1;
      const g = a * 4194304 + b, k = Math.min(u, v) * 4194304 + Math.max(u, v);
      let m = mitteG.get(g);
      if (m === undefined) { m = Z.length; mitteG.set(g, m); kanten.push(a, b); for (let d = 0; d < 3; d++) P.push((P[3 * a + d] + P[3 * b + d]) / 2); Z.push((Z[a] + Z[b]) / 2); }
      let j = mitteUV.get(k);
      if (j === undefined) { j = Q.length; mitteUV.set(k, j); uvKanten.push(Math.min(u, v), Math.max(u, v)); Q.push(m); UV.push((UV[2 * u] + UV[2 * v]) / 2, (UV[2 * u + 1] + UV[2 * v + 1]) / 2); }
      return j;
    };
    for (let t = 0; t < T.length; t += 3) {
      let e = [T[t], T[t + 1], T[t + 2]], m = [teile(e[0], e[1]), teile(e[1], e[2]), teile(e[2], e[0])];
      const zahl = m.filter(x => x >= 0).length;
      if (!zahl) { neu.push(...e); continue; }
      if (zahl === 3) { neu.push(e[0], m[0], m[2], m[0], e[1], m[1], m[2], m[1], e[2], m[0], m[1], m[2]); continue; }
      // so drehen, dass die ungeteilte (bei zwei) bzw. die geteilte Kante (bei einer) an fester Stelle liegt
      while (zahl === 1 ? m[0] < 0 : m[2] >= 0) { e = [e[1], e[2], e[0]]; m = [m[1], m[2], m[0]]; }
      if (zahl === 1) neu.push(e[0], m[0], e[2], m[0], e[1], e[2]);
      else neu.push(m[0], e[1], m[1], e[0], m[0], m[1], e[0], m[1], e[2]);
    }
    T = neu;
  }
  return {
    punkte: Z.length, basis: netz.punkte, kanten: Uint32Array.from(kanten), uvPunkte: Q.length, uvBasis: netz.quelle.length, uvKanten: Uint32Array.from(uvKanten),
    quelle: Uint32Array.from(Q), uv: Float32Array.from(UV), dreiecke: Uint32Array.from(T), dreieckeG: Uint32Array.from(T, j => Q[j]),
  };
}

// Werte der Elternpunkte linear auf die neuen Punkte fortsetzen (Eltern stehen immer davor)
export function setzeFort(werte: Float32Array, kanten: Uint32Array, basis: number, breite = 1) {
  for (let i = 0, z = basis * breite; i < kanten.length; i += 2) {
    const a = kanten[i] * breite, b = kanten[i + 1] * breite;
    for (let k = 0; k < breite; k++) werte[z++] = (werte[a + k] + werte[b + k]) / 2;
  }
  return werte;
}
// Körperpunkt (UV-Nummer im groben Netz), aus dem ein feiner UV-Punkt entstanden ist – für das Antippen
export function stammUV(h: HautNetz, j: number) { while (j >= h.uvBasis) j = h.uvKanten[2 * (j - h.uvBasis)]; return j; }

export class HautVerformer {
  readonly pos: Float32Array; readonly nor: Float32Array;       // gemeinsame Punkte
  readonly posUV: Float32Array; readonly norUV: Float32Array;   // für die GPU
  constructor(readonly netz: HautNetz) {
    this.pos = new Float32Array(3 * netz.punkte); this.nor = new Float32Array(3 * netz.punkte);
    this.posUV = new Float32Array(3 * netz.uvPunkte); this.norUV = new Float32Array(3 * netz.uvPunkte);
  }
  // P, N: Punkte und Normalen des groben Körpernetzes; versatz: Meter entlang der Normalen je feinem Punkt
  // frei: zusätzliche Verschiebung einzelner Punkte in beliebiger Richtung (Achselfalten), staerke je Punkt
  verforme(P: Float32Array, N: Float32Array, versatz?: Float32Array | null, falten?: { nr: Uint32Array; weg: Float32Array; staerke: ArrayLike<number> } | null) {
    const { netz: h, pos: X, nor: M } = this, K = h.kanten;
    X.set(P); M.set(N);
    // Kantenmitten auf der gekrümmten Fläche statt auf der geraden Kante (PN-Dreiecke, Vlachos 2001)
    for (let i = 0, z = 3 * h.basis; i < K.length; i += 2, z += 3) {
      const a = 3 * K[i], b = 3 * K[i + 1];
      const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2];
      const wa = (dx * M[a] + dy * M[a + 1] + dz * M[a + 2]) / 8, wb = (dx * M[b] + dy * M[b + 1] + dz * M[b + 2]) / 8;
      let l = 0;
      for (let k = 0; k < 3; k++) { X[z + k] = (X[a + k] + X[b + k]) / 2 - wa * M[a + k] + wb * M[b + k]; const n = M[a + k] + M[b + k]; M[z + k] = n; l += n * n; }
      l = 1 / (Math.sqrt(l) || 1); M[z] *= l; M[z + 1] *= l; M[z + 2] *= l;
    }
    if (versatz) for (let i = 0; i < h.punkte; i++) { const d = versatz[i]; if (d) { X[3 * i] += d * M[3 * i]; X[3 * i + 1] += d * M[3 * i + 1]; X[3 * i + 2] += d * M[3 * i + 2]; } }
    if (falten) for (let q = 0; q < falten.nr.length; q++) { const i = falten.nr[q], w = falten.staerke[i]; X[3 * i] += w * falten.weg[3 * q]; X[3 * i + 1] += w * falten.weg[3 * q + 1]; X[3 * i + 2] += w * falten.weg[3 * q + 2]; }
    normalen(X, h.dreieckeG, M);
    const q = h.quelle, A = this.posUV, B = this.norUV;
    for (let j = 0; j < q.length; j++) { const s = 3 * q[j], z = 3 * j; A[z] = X[s]; A[z + 1] = X[s + 1]; A[z + 2] = X[s + 2]; B[z] = M[s]; B[z + 1] = M[s + 1]; B[z + 2] = M[s + 2]; }
  }
}

// ---------- gebackene Hautform ----------
export const FORM_MU = 1.25;               // Muskelstand, für den die Hautform gebacken ist
// Wie weit sich die Haut über die Muskelform spannt: 0 beim Startmuskel, 1 beim Muskelstand der Hautform; Fett dämpft (fett: 1 = wenig, 0 = viel)
export const spannung = (mu: number, muStart: number, fett: number) => Math.min(1.25, Math.max(0, (mu - muStart) / (FORM_MU - muStart))) * (0.35 + 0.65 * fett);
export const FORM_STUFE = 0.00025;         // Meter je Zählschritt (Int8)
// versatz: Meter entlang der Normalen; frei: Umgebungslicht 0..1; nr/weg: freie Verschiebung einzelner Punkte in der lockeren Haltung
export interface Hautform { versatz: Float32Array; frei: Float32Array; nr: Uint32Array; weg: Float32Array }
export function entpackeHautform(puffer: ArrayBuffer, h: HautNetz): Hautform {
  const n = new DataView(puffer).getUint32(0, true);
  const m = puffer.byteLength >= 8 + 2 * n ? new DataView(puffer).getUint32(4 + 2 * n, true) : -1;
  if (n !== h.punkte || puffer.byteLength !== 8 + 2 * n + 7 * m) throw new Error(`Hautform passt nicht zum Netz (${n} statt ${h.punkte} Punkte)`);
  return { versatz: Float32Array.from(new Int8Array(puffer, 4, n), x => x * FORM_STUFE), frei: Float32Array.from(new Uint8Array(puffer, 4 + n, n), x => x / 255),
    nr: Uint32Array.from({ length: m }, (_, q) => new DataView(puffer).getUint32(8 + 2 * n + 4 * q, true)), weg: Float32Array.from(new Int8Array(puffer, 8 + 2 * n + 4 * m, 3 * m), x => x * FORM_STUFE) };
}
export async function ladeHautform(g: Geschlecht, h: HautNetz, basis: string): Promise<Hautform> {
  const r = await fetch(`${basis}modelle/hautform-${g}.bin`);
  if (!r.ok) throw new Error(`Hautform nicht geladen (HTTP ${r.status})`);
  return entpackeHautform(await r.arrayBuffer(), h);
}
