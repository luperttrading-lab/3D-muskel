// Muskelmodell mit echten Muskelformen (public/modelle/muskeln-<m|w>.bin, erzeugt von tools/muskel-backen.mjs).
// Quelle der Formen: BodyParts3D, © The Database Center for Life Science, CC BY 4.0 – auf unseren Körper eingepasst.
//
// Jeder Muskelpunkt hängt an vier Punkten der Körperoberfläche und macht deren Verschiebung mit. Zusätzlich wächst jeder
// Muskel in die Dicke, proportional zu seiner eigenen Dicke. Körperfett spielt hier keine Rolle: Fett liegt über dem Muskel.
import type { Geschlecht, KoerperDaten } from './daten';
import { Verformer } from './morph';
import { EINHEITEN } from '../engine/muskeln';

interface Abschnitt { off: number; n: number; typ: string }
export interface MuskelNetzDaten {
  punkte: number;
  ruhe: Float32Array;          // Lage im Bindungszustand (lockere Haltung), punkte × 3
  nr: Uint16Array; gew: Float32Array;   // je Punkt vier Körperpunkte mit Gewicht
  dreiecke: Uint32Array;
  einheit: Uint8Array;         // Index der Muskeleinheit, 0 = keine
  art: Uint8Array;             // je Punkt: Gewebe (0 Knochen, 128 Sehne, 255 Muskel), Sehnenanteil, Verschattung, Lage längs
  phase: Float32Array;         // Querlage zur Faser in Metern
  bauch: Float32Array;         // Muskeldicke in Metern (ohne Sehnenanteil)
  tief: Float32Array;          // Unterlage: so weit rückt die Haut nach innen, je Körperpunkt
  bindung: { mu: number; omega: number };
}
const TYPEN = { Int16Array, Uint16Array, Uint32Array, Uint8Array } as const;

export function entpackeMuskeln(puffer: ArrayBuffer): MuskelNetzDaten {
  const laenge = new DataView(puffer).getUint32(0, true);
  const kopf = JSON.parse(new TextDecoder().decode(new Uint8Array(puffer, 4, laenge))) as { punkte: number; quant: number; bindung: { mu: number; omega: number }; spiegelPunkte: number; spiegelDreiecke: number; felder: Record<string, Abschnitt> };
  const feld = (k: string) => { const a = kopf.felder[k]; return new TYPEN[a.typ as keyof typeof TYPEN](puffer, 4 + laenge + a.off, a.n); };
  const pos = feld('pos'), nr = feld('nr'), gew = feld('gew'), D = feld('dreiecke'), spiegel = feld('spiegel'), einheit = feld('einheit'), gewebe = feld('gewebe'), sehne = feld('sehne'), ao = feld('ao'), phi = feld('phi'), phase = feld('phase'), bauch = feld('bauch'), tief = feld('tief');
  // Gespeichert ist die linke Körperseite (Einheiten »L«) plus die Teile der Körpermitte; die rechte Seite entsteht durch Spiegeln
  const h = kopf.punkte, s = kopf.spiegelPunkte, n = h + s, ds = kopf.spiegelDreiecke;
  const m: MuskelNetzDaten = {
    punkte: n, ruhe: new Float32Array(3 * n), nr: new Uint16Array(4 * n), gew: new Float32Array(4 * n), dreiecke: new Uint32Array(D.length + ds), einheit: new Uint8Array(n), art: new Uint8Array(4 * n),
    phase: new Float32Array(n), bauch: new Float32Array(n), tief: Float32Array.from(tief, x => x / 255 * 0.04), bindung: kopf.bindung,
  };
  for (let i = 0; i < n; i++) {
    const r = i >= h, q = r ? i - h : i;
    for (let k = 0; k < 3; k++) m.ruhe[3 * i + k] = pos[3 * q + k] * kopf.quant * (r && k === 0 ? -1 : 1);
    let summe = 0; for (let k = 0; k < 4; k++) summe += gew[4 * q + k];
    for (let k = 0; k < 4; k++) { m.nr[4 * i + k] = r ? spiegel[nr[4 * q + k]] : nr[4 * q + k]; m.gew[4 * i + k] = gew[4 * q + k] / (summe || 1); }
    m.einheit[i] = einheit[q] ? einheit[q] + (r ? 1 : 0) : 0;      // R folgt im Index direkt auf L
    m.art[4 * i] = [0, 128, 255][gewebe[q]]; m.art[4 * i + 1] = sehne[q]; m.art[4 * i + 2] = ao[q]; m.art[4 * i + 3] = phi[q];
    m.phase[i] = phase[q] * 1e-4; m.bauch[i] = bauch[q] / 255 * 0.04;
  }
  m.dreiecke.set(D);
  for (let t = 0; t < ds; t += 3) { m.dreiecke[D.length + t] = D[t] + h; m.dreiecke[D.length + t + 1] = D[t + 2] + h; m.dreiecke[D.length + t + 2] = D[t + 1] + h; }
  return m;
}

const cache = new Map<Geschlecht, Promise<MuskelNetzDaten>>();
export function ladeMuskeln(g: Geschlecht, basis = import.meta.env.BASE_URL): Promise<MuskelNetzDaten> {
  if (!cache.has(g)) {
    cache.set(g, fetch(`${basis}modelle/muskeln-${g}.bin`).then(async r => {
      if (!r.ok) throw new Error(`Muskelmodell nicht geladen (HTTP ${r.status})`);
      return entpackeMuskeln(await r.arrayBuffer());
    }).catch(e => { cache.delete(g); throw e; }));
  }
  return cache.get(g)!;
}

// Wachstum normal zur Oberfläche je Einheit μ, als Anteil der Muskeldicke.
// DICKENWACHSTUM/DICKENSCHWUND: Mindestzuschlag zu dem, was die Körperform selbst mitbringt (beim Untrainierten weniger, sonst
// klaffen Spalten). DICKE_SOLL/SCHWUND_SOLL: so viel muss zusammen mit der Körperform mindestens herauskommen. Die Körperform
// allein verteilt den Zuwachs ungleich – beim Mann würde der Bizeps mit dem Training sonst dünner.
export const DICKENWACHSTUM = 0.28, DICKENSCHWUND = 0.1, DICKE_SOLL = 0.5, SCHWUND_SOLL = 0.25, ZUSCHLAG_MAX = 0.6;
// Flache Muskeln (Brust, Schulter, Nacken, Latissimus, Gesäß, Bauch) sind in der Vorlage nur wenige Millimeter dick. Wachstum
// proportional zur eigenen Dicke gäbe bei ihnen Bruchteile eines Millimeters – die Brust bliebe flach, während Arme und Beine
// zulegen. Faktor je Muskel auf die wirksame Dicke; gilt auch im Bäcker (Sichtbarkeit) und damit für die Hautform.
const WUCHS_FAKTOR: Record<string, number> = {
  brust_u: 3.4, brust_o: 3.4, delt_v: 3, delt_s: 2, delt_h: 2, trapez_o: 4.5, trapez_m: 2.5, lat: 8, glut_max: 2, glut_med: 1.5,
  bauch_g: 2.5, bauch_s: 2, serratus: 2.5,
};
// Bei der Frau bringt die Körperform an Brust und Nacken anderes mit: Brust weniger (liegt unter der Brustdrüse), Nacken und vordere Schulter mehr
const WUCHS_FAKTOR_W: Record<string, number> = { brust_u: 2.2, brust_o: 2.4, trapez_o: 7, delt_v: 4 };
export const wuchsFaktor = (id: string, g: Geschlecht) => (g === 'w' ? WUCHS_FAKTOR_W[id] : undefined) ?? WUCHS_FAKTOR[id] ?? 1;
// Beim Untrainierten höchstens so viele Meter unter die Bindungslage, sonst tauchen flache Muskeln unter die Unterlage
const SCHWUND_MAX = 0.002;

export class MuskelVerformer {
  readonly pos: Float32Array;
  readonly nor: Float32Array;
  private readonly bezug: Float32Array;     // Körperoberfläche im Bindungszustand
  private readonly ruheN: Float32Array;
  private readonly wuchs: Float32Array;     // wirksame Dicke je Punkt fürs Wachstum (mit Faktor je Muskel)
  private readonly duenn: Float32Array;     // … fürs Schrumpfen unter den Bindungszustand (ohne Faktor)
  private readonly zuschlag = new Float32Array(256);   // je Einheit: Anteil der Muskeldicke, der zusätzlich aufgetragen wird
  constructor(readonly netz: MuskelNetzDaten, koerper: KoerperDaten, poseM: Float32Array | null) {
    const v = new Verformer(koerper.koerper);
    v.setzePose(koerper.haut, poseM);
    v.verforme(() => netz.bindung.mu, netz.bindung.omega);
    this.bezug = v.pos.slice();
    this.pos = new Float32Array(netz.ruhe);
    this.nor = new Float32Array(netz.ruhe.length);
    this.normalen();
    this.ruheN = this.nor.slice();
    // Verdeckte Stellen (tiefe Muskeln, Furchen) wachsen kaum, sonst stoßen tiefe Muskeln durch die Sehnen darüber
    const faktor = new Float32Array(256).fill(1); for (const e of EINHEITEN) faktor[e.index] = wuchsFaktor(e.id, koerper.geschlecht);
    this.duenn = netz.bauch.map((d, i) => d * Math.min(1, netz.art[4 * i + 2] / 90));
    this.wuchs = this.duenn.map((d, i) => d * faktor[netz.einheit[i]]);
  }
  // koerper: aktuelle Körperoberfläche (gemeinsame Punkte) bei Bindungsfett; mu je Einheit
  verforme(koerper: Float32Array, mu: Float32Array) {
    const { nr, gew, ruhe, einheit, punkte, art } = this.netz, { bezug: B, ruheN: N, pos: P, zuschlag, wuchs, duenn } = this;
    this.berechneZuschlag(koerper, mu);
    for (let i = 0; i < punkte; i++) {
      let x = ruhe[3 * i], y = ruhe[3 * i + 1], z = ruhe[3 * i + 2];
      for (let k = 4 * i; k < 4 * i + 4; k++) { const w = gew[k], q = 3 * nr[k]; x += w * (koerper[q] - B[q]); y += w * (koerper[q + 1] - B[q + 1]); z += w * (koerper[q + 2] - B[q + 2]); }
      const e = einheit[i];
      // Sehnenbänder (Tractus) werden vom Muskel darunter nach außen gedrückt, schrumpfen aber nicht: Das dünne Band würde sich umstülpen
      if (e && (zuschlag[e] > 0 || art[4 * i] > 200)) { const d = zuschlag[e] * (zuschlag[e] > 0 ? wuchs[i] : duenn[i]); x += d * N[3 * i]; y += d * N[3 * i + 1]; z += d * N[3 * i + 2]; }
      P[3 * i] = x; P[3 * i + 1] = y; P[3 * i + 2] = z;
    }
    this.normalen();
  }
  // Je Einheit: Wie viel Dicke bringt die Verschiebung der Körperoberfläche schon mit? Das ist die mittlere Ausdehnung
  // S = Σ (u − ū)·n (ū = Verschiebung des ganzen Muskels, zählt nicht). Es fehlt der Rest bis zum Sollwert:
  //   Zuschlag = Soll·Δμ − S / Σ Dicke
  private berechneZuschlag(koerper: Float32Array, mu: Float32Array) {
    const { nr, gew, einheit, punkte, bindung, art } = this.netz, { bezug: B, ruheN: N, zuschlag } = this, m = mu.length, s = new Float64Array(m * 9);
    for (let i = 0; i < punkte; i++) {
      const e = 9 * einheit[i], wuchs = mu[einheit[i]] > bindung.mu ? this.wuchs : this.duenn; if (!e || !wuchs[i] || art[4 * i] < 200) continue;
      let x = 0, y = 0, z = 0;
      for (let k = 4 * i; k < 4 * i + 4; k++) { const w = gew[k], q = 3 * nr[k]; x += w * (koerper[q] - B[q]); y += w * (koerper[q + 1] - B[q + 1]); z += w * (koerper[q + 2] - B[q + 2]); }
      const nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
      s[e] += x; s[e + 1] += y; s[e + 2] += z; s[e + 3] += nx; s[e + 4] += ny; s[e + 5] += nz; s[e + 6] += x * nx + y * ny + z * nz; s[e + 7] += wuchs[i]; s[e + 8]++;
    }
    for (let u = 1; u < m; u++) {
      const e = 9 * u, n = s[e + 8], dm = mu[u] - bindung.mu; if (!n) { zuschlag[u] = 0; continue; }
      const S = s[e + 6] - (s[e] * s[e + 3] + s[e + 1] * s[e + 4] + s[e + 2] * s[e + 5]) / n, a = S / s[e + 7];
      zuschlag[u] = dm > 0 ? Math.min(ZUSCHLAG_MAX, Math.max(DICKENWACHSTUM * dm, DICKE_SOLL * dm - a)) : Math.max(-0.15, -SCHWUND_MAX * n / s[e + 7], Math.min(DICKENSCHWUND * dm, SCHWUND_SOLL * dm - a));
    }
  }
  private normalen() {
    const { pos: P, nor: N } = this, T = this.netz.dreiecke;
    N.fill(0);
    for (let t = 0; t < T.length; t += 3) {
      const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2];
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
    }
    for (let i = 0; i < N.length; i += 3) { const l = 1 / (Math.hypot(N[i], N[i + 1], N[i + 2]) || 1); N[i] *= l; N[i + 1] *= l; N[i + 2] *= l; }
  }
}
