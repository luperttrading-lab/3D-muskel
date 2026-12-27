// Wo in der Muskelansicht die Haut stehen bleibt: Kopf ab der Kieferlinie, Hände ab dem Handgelenk, Füße ab dem Knöchel.
// Gemeinsam genutzt von der Darstellung (Haut dort sichtbar, sonst als Unterlage nach innen gezogen) und vom Muskel-Bäcker.
import type { KoerperDaten } from './daten';

const glatt = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 1 = Haut, 0 = Muskelbereich; je gemeinsamem Punkt in der Ruhehaltung
export function hautZone(daten: KoerperDaten): Float32Array {
  const P = daten.koerper.grund, G = daten.gelenke, k = daten.groesse / 1.79, n = daten.koerper.punkte, out = new Float32Array(n);
  const kopf = G['head'], kiefer = G['jaw'], ell = G['l-elbow'], hand = G['l-hand'], fuss = G['l-ankle'], schulter = G['l-shoulder'];
  const u = [hand[0] - ell[0], hand[1] - ell[1], hand[2] - ell[2]], l2 = u[0] ** 2 + u[1] ** 2 + u[2] ** 2;
  for (let i = 0; i < n; i++) {
    const x = Math.abs(P[3 * i]), y = P[3 * i + 1], z = P[3 * i + 2];
    const vorn = glatt(kopf[2] - 0.05 * k, kiefer[2] + 0.02 * k, z), grenze = kopf[1] - 0.012 * k + vorn * (kiefer[1] - 0.026 * k - kopf[1] + 0.012 * k);
    let w = x < schulter[0] ? glatt(grenze - 0.012 * k, grenze + 0.012 * k, y) : 0;
    // Hand: jenseits des Handgelenks und nahe der verlängerten Unterarmachse (sonst zählt bei der Frau die Wade mit)
    const v = [x - ell[0], y - ell[1], z - ell[2]], t = (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / l2;
    if (t > 0.85 && Math.hypot(v[0] - t * u[0], v[1] - t * u[1], v[2] - t * u[2]) < 0.16 * k && t < 2) w = Math.max(w, glatt(0.9, 0.97, t));
    out[i] = Math.max(w, 1 - glatt(fuss[1] + 0.015 * k, fuss[1] + 0.04 * k, y));
  }
  return out;
}
