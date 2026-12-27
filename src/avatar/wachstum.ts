// Wachstumsfelder der Körperform und die Muskeln, die sie steuern (mit Gewicht). Gemeinsam genutzt von der Darstellung und
// vom Haut-Bäcker (tools/haut-kern.ts), damit beide denselben trainierten Körper rechnen.
import { einheitIndex, SEITEN } from '../engine/muskeln';
import type { KoerperDaten } from './daten';
import { gemeinsameDreiecke } from './masken';
import { hautZone } from './hautzone';
import { beinFelder, breitenFeld, halsFeld, type FormFeld } from './morph';

// V-Form des Oberkörpers, Oberschenkel, Wade, Gesäß, Oberarm, Hals
const FELD_IDS: [string, number][][] = [
  [['lat', 0.3], ['delt_s', 0.15], ['delt_v', 0.08], ['delt_h', 0.08], ['brust_u', 0.12], ['brust_o', 0.06], ['trapez_o', 0.08], ['trapez_m', 0.05], ['serratus', 0.08]],
  [['rect_fem', 0.2], ['vast_lat', 0.2], ['vast_med', 0.15], ['hamstrings', 0.25], ['adduktoren', 0.15], ['sartorius', 0.05]],
  [['gastro', 0.5], ['soleus', 0.35], ['tibialis', 0.15]],
  [['glut_max', 0.7], ['glut_med', 0.3]],
  [['bizeps', 0.4], ['trizeps', 0.45], ['brachialis', 0.15]],
  [['trapez_o', 0.7], ['trapez_m', 0.3]],
];
const feldIdx = FELD_IDS.map(ids => SEITEN.map(s => ids.map(([id, w]) => [einheitIndex(id, s), w] as [number, number])));

export function wachstumsFelder(daten: KoerperDaten): FormFeld[] {
  const bein = beinFelder(daten.koerper, daten.gelenke);
  // Hals: am Übergang zum Kopf auf null, damit Gesicht, Haaransatz und Ohren bleiben, wo Haare und Augen sitzen
  const hals = halsFeld(daten.koerper, daten.gelenke), zone = hautZone(daten);
  for (let i = 0; i < zone.length; i++) for (let k = 0; k < 3; k++) hals.d[3 * i + k] *= 1 - zone[i];
  return [breitenFeld(daten.koerper, daten.gelenke, daten.haut, daten.skelett), bein.oberschenkel, bein.wade, bein.gesaess, bein.oberarm, hals];
}
// Das Oberteil der Frau spannt sich glatt über die Brust: Die vorderste Stelle wird im Umkreis von 5 cm eingeebnet.
export function stoffFeld(daten: KoerperDaten): FormFeld {
  const P = daten.koerper.grund, n = daten.koerper.punkte, d = new Float32Array(3 * n), links = Uint8Array.from({ length: n }, (_, i) => (P[3 * i] >= 0 ? 1 : 0));
  if (daten.geschlecht !== 'w') return { d, links };
  const y0 = daten.gelenke['pelvis'][1], H = daten.gelenke['neck'][1] - y0, T = gemeinsameDreiecke(daten.koerper), nb: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) { nb[T[t + k]].add(T[t + (k + 1) % 3]); nb[T[t + k]].add(T[t + (k + 2) % 3]); }
  const Q = Float32Array.from(P);
  for (const s of [1, -1]) {
    let spitze = -1;
    for (let i = 0; i < n; i++) { const v = (P[3 * i + 1] - y0) / H; if (s * P[3 * i] > 0.03 && s * P[3 * i] < daten.gelenke['l-shoulder'][0] && v > 0.5 && v < 0.8 && (spitze < 0 || P[3 * i + 2] > P[3 * spitze + 2])) spitze = i; }
    const w = (i: number) => { const r = Math.hypot(P[3 * i] - P[3 * spitze], P[3 * i + 1] - P[3 * spitze + 1], P[3 * i + 2] - P[3 * spitze + 2]) / 0.05; return r < 1 ? (1 - r * r) ** 2 : 0; };
    const nah = Array.from({ length: n }, (_, i) => i).filter(i => w(i) > 0);
    for (let runde = 0; runde < 12; runde++) { const R = Q.slice(); for (const i of nah) for (let k = 0; k < 3; k++) { let m = 0; for (const j of nb[i]) m += R[3 * j + k]; Q[3 * i + k] += w(i) * (m / nb[i].size - R[3 * i + k]); } }
  }
  for (let i = 0; i < d.length; i++) d[i] = Q[i] - P[i];
  return { d, links };
}
// Ausprägung je Feld und Seite aus den steuernden Muskeln relativ zum Startmuskel (Arcade-Spanne 0,42 → 1,3 = 0,88)
export function feldStaerken(felder: FormFeld[], mu: ArrayLike<number>, mu0: number | undefined): { feld: FormFeld; L: number; R: number }[] {
  const stark = (liste: [number, number][]) => (mu0 === undefined ? 0 : Math.min(1.3, Math.max(0, (liste.reduce((s, [e, w]) => s + w * mu[e], 0) - mu0) / 0.88)));
  return felder.map((feld, k) => ({ feld, L: stark(feldIdx[k][0]), R: stark(feldIdx[k][1]) }));
}
