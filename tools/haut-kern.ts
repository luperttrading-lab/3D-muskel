// Haut-Bäcker: spannt die Haut über das trainierte Muskelmodell.
//   1. Körper und Muskeln beim Muskelstand FORM_MU rechnen – genau wie die App.
//   2. Von jedem Punkt des feinen Hautnetzes senkrecht nach innen auf die Muskeln schauen: Höhe der Muskeloberfläche über der Haut.
//   3. Schmale Furchen überspannen (Haut liegt nicht in jeder Faserlücke auf), glätten, Haut- und Fettschicht dazu → Hautform.
//   4. Brust: Der Muskel der Vorlage trägt außen-unten am meisten auf – unter der Haut sähe das hängend aus. Die Brust wird
//      deshalb als gewölbte Platte geformt: Umriss vom Muskel, Höhe und Ränder nach Maß, Rinne am Brustbein bleibt.
//   5. Verschattung der so geformten Haut (Furchen zwischen den Muskeln).
//   6. Was feiner ist als das Netz (Sehnenzüge am Bauch, Muskelränder), kommt als Relief in eine Textur.
import fs from 'node:fs';
import { entpacke } from '../src/avatar/daten';
import { FORM_MU, FORM_STUFE, HautVerformer, verfeinere } from '../src/avatar/hautnetz';
import { hautZone } from '../src/avatar/hautzone';
import { Verformer } from '../src/avatar/morph';
import { entpackeMuskeln, MuskelVerformer } from '../src/avatar/muskelnetz';
import { poseMatrizen } from '../src/avatar/pose';
import { feldStaerken, stoffFeld, wachstumsFelder } from '../src/avatar/wachstum';
import { ANZAHL_EINHEITEN, einheitIndex, SEITEN } from '../src/engine/muskeln';
import { basis, glatt, halbkugel, klemme, nachbarn, punkt, Strahlbaum, type V3 } from './muskel-geometrie';

const MU0 = 0.42;                 // Startmuskel der App
const HAUTDICKE = 0.0025;         // Haut mit wenig Fett über dem Muskel
const VOR = 0.045, TIEFE = 0.095; // Strahl: Start vor der Haut, Länge
const BRUST_HOEHE = { m: 0.014, w: 0.008 };   // Wölbung der Brustplatte über dem Brustbein beim Muskelstand FORM_MU
// Brustwarze in der Ruhehaltung (x, y in Metern), gemessen in den Hauttexturen haut-<m|w>-hell.jpg über die UV-Karte
const BRUSTWARZE = { m: [0.103, 1.305], w: [0.108, 1.213] };
export const RELIEF_STUFE = 7e-5;

export function backeHaut(g: 'm' | 'w', muskelBin: ArrayBuffer, GR = 1024): { form: Buffer; relief: Uint8Array } {
  const daten = entpacke(JSON.parse(fs.readFileSync(`public/modelle/koerper-${g}.json`, 'utf8'))), k = daten.koerper, G = daten.gelenke, sk = daten.skelett!;
  const M = poseMatrizen(sk), v = new Verformer(k), netz = entpackeMuskeln(muskelBin), mv = new MuskelVerformer(netz, daten, M);
  const mu = new Float32Array(ANZAHL_EINHEITEN).fill(FORM_MU), om = netz.bindung.omega;
  v.setzePose(daten.haut, M); v.setzeFelder([...feldStaerken(wachstumsFelder(daten), mu, MU0), { feld: stoffFeld(daten), L: 1, R: 1 }]); v.verforme(() => FORM_MU, om, { mu: MU0, omega: om });
  // Brustmuskel hier ohne eigenes Wachstum: seine Wölbung kommt unten als geformte Platte dazu
  const brustE = new Set(['brust_u', 'brust_o'].flatMap(id => SEITEN.map(s => einheitIndex(id, s)))), muM = mu.slice(); for (const e of brustE) muM[e] = netz.bindung.mu;
  mv.verforme(v.pos, muM);
  const zoneB = hautZone(daten), h = verfeinere(k, zoneB), hv = new HautVerformer(h); hv.verforme(v.pos, v.nor);
  const n = h.punkte, fort = (w: Float32Array) => { const a = new Float32Array(n); a.set(w); for (let i = 0; i < h.kanten.length; i += 2) a[h.basis + i / 2] = (a[h.kanten[i]] + a[h.kanten[i + 1]]) / 2; return a; };
  const armK = sk.map(s => (/upperarm|lowerarm|hand/.test(s.name) ? 1 : 0)), armB = new Float32Array(k.punkte);
  for (let i = 0; i < k.punkte; i++) for (let c = 0; c < 4; c++) armB[i] += daten.haut!.gew[4 * i + c] * armK[daten.haut!.idx[4 * i + c]];
  const arm = fort(armB), zone = fort(zoneB), ruheY = new Float32Array(k.punkte), ruheX = new Float32Array(k.punkte), ruheZ = new Float32Array(k.punkte);
  for (let i = 0; i < k.punkte; i++) { ruheX[i] = Math.abs(k.grund[3 * i]); ruheY[i] = k.grund[3 * i + 1]; ruheZ[i] = k.grund[3 * i + 2]; }
  const X = fort(ruheX), Y = fort(ruheY), Z = fort(ruheZ);
  // Muskeldreiecke nach Arm und Rumpf trennen, sonst sieht die Haut des Arms den Rücken
  const armM = new Float32Array(netz.punkte); for (let i = 0; i < netz.punkte; i++) for (let c = 0; c < 4; c++) armM[i] += netz.gew[4 * i + c] * armB[netz.nr[4 * i + c]];
  const TA: number[] = [], TR: number[] = [], D = netz.dreiecke;
  for (let t = 0; t < D.length; t += 3) { const a = (armM[D[t]] + armM[D[t + 1]] + armM[D[t + 2]]) / 3, e = [D[t], D[t + 1], D[t + 2]]; if (a > 0.15) TA.push(...e); if (a < 0.85) TR.push(...e); }
  const bA = new Strahlbaum(mv.pos, TA), bR = new Strahlbaum(mv.pos, TR);
  let treffer = -1;      // zuletzt getroffener Muskelpunkt
  const hoehe = (o: V3, N: V3, a: number) => { const b = a > 0.5 ? bA : bR, l = b.strahl([o[0] + VOR * N[0], o[1] + VOR * N[1], o[2] + VOR * N[2]], [-N[0], -N[1], -N[2]], TIEFE, 1e-5, false, true); treffer = l === Infinity ? -1 : (b === bA ? TA : TR)[3 * b.dreieck]; return l === Infinity ? NaN : VOR - l; };

  // ---- Hautform je Netzpunkt ----
  const nb = nachbarn({ P: Float64Array.from(hv.pos), T: h.dreieckeG }), H = new Float32Array(n).fill(NaN);
  // brustRoh: 1, wo unter der Haut zuerst der Brustmuskel liegt; zum Ansatz am Oberarm hin auslaufend
  const brustRoh = new Float32Array(n);
  for (let i = 0; i < n; i++) if (zone[i] < 0.98) { H[i] = hoehe(punkt(hv.pos, i), punkt(hv.nor, i), arm[i]); if (treffer >= 0 && brustE.has(netz.einheit[treffer])) brustRoh[i] = 1 - glatt(0.5, 0.95, netz.art[4 * treffer + 3] / 255); }
  const abst = (a: number, b: number) => Math.hypot(hv.pos[3 * a] - hv.pos[3 * b], hv.pos[3 * a + 1] - hv.pos[3 * b + 1], hv.pos[3 * a + 2] - hv.pos[3 * b + 2]);
  const umfeld = (i: number, r: number) => { const s = new Set([i]), l = [i]; for (let q = 0; q < l.length; q++) for (const j of nb[l[q]]) if (!s.has(j) && abst(i, j) <= r) { s.add(j); l.push(j); } return l; };
  const frei = Array.from({ length: n }, (_, i) => i).filter(i => zone[i] < 0.98);
  const filter = (A: Float32Array, r: number, f: (l: number[], i: number) => number, liste = frei) => { const B = A.slice(); for (const i of liste) B[i] = f(umfeld(i, r), i); return B; };
  const extrem = (A: Float32Array, r: number, s: number) => filter(A, r, l => { let m = NaN; for (const j of l) if (!Number.isNaN(A[j]) && (Number.isNaN(m) || s * A[j] > s * m)) m = A[j]; return m; });
  const zu = extrem(extrem(H, 0.011, 1), 0.011, -1);      // Schließen: erst größter, dann kleinster Wert im Umfeld
  const gauss = (A: Float32Array, s: number, liste = frei) => filter(A, 2.5 * s, (l, i) => { let a = 0, w = 0; for (const j of l) if (!Number.isNaN(A[j])) { const q = Math.exp(-((abst(i, j) / s) ** 2) / 2); a += q * A[j]; w += q; } return w ? a / w : NaN; }, liste);
  const breit = gauss(zu, 0.016), eng = gauss(zu, 0.0085);
  const mk = { hals: G['l-clavicle'][1], schulter: G['l-shoulder'], huefte: G['l-upper-leg'] };
  // Am Rumpf und um die Achsel stärker glätten: Dort liegt mehr Unterhaut, und die Faserbündel von Brust und Sägemuskel gäben Falten
  const achsel = (i: number) => 1 - glatt(0.06, 0.13, Math.hypot(X[i] - mk.schulter[0] + 0.02, Y[i] - mk.schulter[1] + 0.09, 0.7 * (Z[i] - mk.schulter[2])));
  const knie = (i: number) => (1 - arm[i]) * Math.exp(-(((Y[i] - G['l-knee'][1] + 0.015) / 0.05) ** 2));
  // Arme und Beine: dünnere Haut, Muskelränder zeichnen sich deutlicher ab als am Rumpf
  const glied = (i: number) => Math.max(arm[i], 1 - glatt(mk.huefte[1] - 0.1, mk.huefte[1], Y[i]));
  // Kleidung spannt sich glatt über Furchen (Grenzen wie im Hautmaterial)
  const rumpf = (t: number) => G['pelvis'][1] + (G['neck'][1] - G['pelvis'][1]) * t, frau = g === 'w', hoseU = mk.huefte[1] + (G['l-knee'][1] - mk.huefte[1]) * (frau ? 0.38 : 0.45), hoseO = G['pelvis'][1] + (frau ? 0.06 : 0.07);
  const band = (y: number, a: number, b: number) => glatt(a - 0.02, a + 0.02, y) * (1 - glatt(b - 0.02, b + 0.02, y));
  const stoff = (i: number) => (1 - arm[i]) * Math.max(band(Y[i], hoseU, hoseO), frau ? band(Y[i], rumpf(0.5), rumpf(0.8)) : 0);
  const brustkorb = (i: number) => (1 - arm[i]) * glatt(rumpf(0.5), rumpf(0.62), Y[i]) * (1 - glatt(rumpf(1), rumpf(1.05), Y[i])) * (Z[i] > mk.schulter[2] ? 1 : 0);
  const glattH = eng.map((x, i) => { const w = Math.max(achsel(i), stoff(i), 0.3 * (1 - glatt(0.2, 0.6, arm[i])) * glatt(mk.huefte[1], mk.huefte[1] + 0.05, Y[i])); return x + w * (breit[i] - x); });
  // Wo die Haut den Muskeln nicht folgt: Hautzonen, Hals zum Teil, Achselhöhle und Schritt (Hautfalten), und wo der Muskel tief unter Fett liegt
  const folgt = (i: number) => {
    if (zone[i] >= 0.98 || Number.isNaN(glattH[i])) return 0;
    const hals = 0.6 * glatt(mk.hals + 0.0, mk.hals + 0.05, Y[i]) * (X[i] < 0.12 ? 1 : 0), dS = Math.hypot(X[i] / 1.4, Y[i] - mk.huefte[1] + 0.05, 0.7 * Z[i]);
    return (1 - zone[i]) * (1 - hals) * (1 - 0.7 * achsel(i)) * (1 - 0.6 * knie(i)) * glatt(0.05, 0.12, dS) * (1 - glatt(0.012, 0.022, -glattH[i]));
  };
  // Brustplatte. Der Brustmuskel der Vorlage endet beim Mann 1 cm über der Brustwarze unserer Hauttextur; tatsächlich sitzt die
  // Brustwarze 2 bis 3 cm über der Unterkante. Die sichtbare Kante liegt deshalb 2,8 cm unter der Brustwarze, läuft vom
  // Brustbein waagrecht nach außen und steigt erst dann zur Achsel an. Bei der Frau liegt die Brust darüber, dort bleibt der Umriss.
  const inB = frei.filter(i => brustRoh[i] > 0.5), ys = inB.map(i => Y[i]).sort((a, b) => a - b), yO = ys[Math.floor(0.97 * ys.length)], [xW, yW] = BRUSTWARZE[g];
  const vorn = (i: number) => arm[i] < 0.3 && Z[i] > mk.schulter[2], kante = (x: number) => yW - 0.028 + 0.065 * glatt(xW, xW + 0.07, x), yU = frau ? ys[Math.floor(0.03 * ys.length)] : kante(0);
  if (!frau) for (const i of frei) if (vorn(i) && X[i] > 0.012 && X[i] < xW + 0.06 && Y[i] > kante(X[i]) && Y[i] < yW + 0.06) brustRoh[i] = 1;
  // weicher Umriss (Gauß über 9 mm): Der Rand steigt über knapp 2 cm an. Das Brustbein füllt sich zu einem Drittel, die Rinne bleibt.
  // Oben am Schlüsselbein ist die Platte flacher als in der unteren Hälfte.
  const brustM = gauss(brustRoh, 0.009), platte = brustM.map(m => glatt(0.2, 0.85, m)), inPlatte = frei.filter(i => brustM[i] > 0.05);
  const brustbein = (i: number) => (vorn(i) ? (1 - glatt(0, 0.04, X[i])) * glatt(yU - 0.03, yU + 0.03, Y[i]) * (1 - glatt(yO - 0.02, yO + 0.01, Y[i])) : 0);
  const kuppel = (i: number) => {
    return BRUST_HOEHE[g] * Math.min(1, platte[i] + 0.35 * brustbein(i)) * (0.45 + 0.55 * glatt(0, 0.5, (yO - Y[i]) / (yO - yU))) * (1 - 0.7 * achsel(i)) * (frau ? 1 - 0.6 * stoff(i) : 1);
  };
  // unter der Platte die übrigen Muskeln einebnen (oberste Reihe des geraden Bauchmuskels, Zacken), sonst drücken sie sich als Beulen durch
  const eben = gauss(glattH, 0.022, inPlatte);
  console.log(g, 'Brustplatte:', inPlatte.length, 'Punkte, Höhe', (100 * yU).toFixed(1), 'bis', (100 * yO).toFixed(1), 'cm');
  const form = new Float32Array(n); for (const i of frei) if (!Number.isNaN(glattH[i])) { const f = klemme((glattH[i] + Math.max(platte[i], brustbein(i)) * (eben[i] - glattH[i]) + HAUTDICKE) * folgt(i), -0.02, 0.03); form[i] = f + stoff(i) * (Math.max(f, 0) - f) + kuppel(i); }   // Stoff sinkt nicht in die Leiste ein
  const formG = gauss(form, 0.006);
  // Stoff überspannt auch größere Mulden (Leiste, zwischen den Gesäßhälften)
  const formS = gauss(formG, 0.02); for (const i of frei) formG[i] += stoff(i) * (formS[i] - formG[i]);
  const st = [...frei].map(i => formG[i]).sort((a, b) => a - b), qn = (p: number) => (1000 * st[Math.floor(p * (st.length - 1))]).toFixed(1);
  console.log(g, `Hautform: ${n} Punkte, ${h.dreiecke.length / 3} Dreiecke; Versatz mm 1/10/50/90/99 %:`, qn(0.01), qn(0.1), qn(0.5), qn(0.9), qn(0.99), '; ohne Treffer', frei.filter(i => Number.isNaN(H[i])).length);
  // Verschattung der trainierten Haut im Nahbereich: je Punkt der freie Anteil einer Halbkugel
  const tv = new HautVerformer(h); tv.verforme(v.pos, v.nor, formG);
  const tb = new Strahlbaum(tv.pos, h.dreieckeG), HK = halbkugel(96), WEIT = 0.05, frei01 = new Float32Array(n).fill(1);
  for (const i of frei) {
    const N = punkt(tv.nor, i), [a, b] = basis(N), p = punkt(tv.pos, i), o: V3 = [p[0] + 0.0012 * N[0], p[1] + 0.0012 * N[1], p[2] + 0.0012 * N[2]]; let s = 0;
    for (const r of HK) { const l = tb.strahl(o, [0, 1, 2].map(d => r[0] * a[d] + r[1] * b[d] + r[2] * N[d]) as V3, WEIT); s += l === Infinity ? 1 : l / WEIT; }
    frei01[i] = s / HK.length;
  }
  const schatten = gauss(frei01, 0.012);
  const roh = Buffer.alloc(4 + 2 * n); roh.writeUInt32LE(n, 0);
  for (let i = 0; i < n; i++) { roh.writeInt8(klemme(Math.round(formG[i] / FORM_STUFE), -127, 127), 4 + i); roh.writeUInt8(Math.round(255 * (1 - Math.min(0.3, 0.7 * (1 - schatten[i])) * folgt(i))), 4 + n + i); }

  // ---- Feinrelief als Textur ----
  const A = new Float32Array(GR * GR), W = new Float32Array(GR * GR), F = new Float32Array(GR * GR), T = h.dreiecke; let mm = 0, zahl = 0;
  const fo = Float32Array.from({ length: n }, (_, i) => folgt(i) * (1 - achsel(i)) * (1 - 0.75 * brustkorb(i)) * (1 - 0.8 * stoff(i)) * (1 + 0.9 * glied(i)) * (1 - 0.85 * platte[i]));
  for (let t = 0; t < T.length; t += 3) {
    const e = [T[t], T[t + 1], T[t + 2]], c = e.map(j => h.quelle[j]); if (c.every(i => zone[i] >= 0.98)) continue;
    const U = e.map(j => h.uv[2 * j] * GR - 0.5), V = e.map(j => (1 - h.uv[2 * j + 1]) * GR - 0.5), det = (V[1] - V[2]) * (U[0] - U[2]) + (U[2] - U[1]) * (V[0] - V[2]); if (Math.abs(det) < 1e-9) continue;
    mm += abst(c[0], c[1]) / (Math.hypot(U[0] - U[1], V[0] - V[1]) || 1); zahl++;
    for (let y = Math.max(0, Math.ceil(Math.min(...V) - 0.01)); y <= Math.min(GR - 1, Math.max(...V) + 0.01); y++) for (let x = Math.max(0, Math.ceil(Math.min(...U) - 0.01)); x <= Math.min(GR - 1, Math.max(...U) + 0.01); x++) {
      const a = ((V[1] - V[2]) * (x - U[2]) + (U[2] - U[1]) * (y - V[2])) / det, b = ((V[2] - V[0]) * (x - U[2]) + (U[0] - U[2]) * (y - V[2])) / det, w = [a, b, 1 - a - b]; if (w.some(q => q < -0.01)) continue;
      const o: V3 = [0, 0, 0], N: V3 = [0, 0, 0]; let ar = 0, f = 0, gl = 0; for (let q = 0; q < 3; q++) { ar += w[q] * arm[c[q]]; f += w[q] * fo[c[q]]; gl += w[q] * glattH[c[q]]; for (let d = 0; d < 3; d++) { o[d] += w[q] * hv.pos[3 * c[q] + d]; N[d] += w[q] * hv.nor[3 * c[q] + d]; } }
      const l = Math.hypot(...N), z = hoehe(o, [N[0] / l, N[1] / l, N[2] / l], ar), i = y * GR + x; F[i] = f; if (!Number.isNaN(gl)) { A[i] = Number.isNaN(z) ? gl : klemme(z, gl - 0.005, gl + 0.005); W[i] = 1; }   // Strahlen zwischen zwei Sehnen hindurch: geglättete Höhe, sonst Pickel
    }
  }
  const weich = (B: Float32Array, W: Float32Array, sigma: number, norm = true) => {   // normierte Faltung: nur innerhalb der UV-Inseln
    const r = Math.ceil(2.5 * sigma), K = Array.from({ length: 2 * r + 1 }, (_, q) => Math.exp(-(((q - r) / sigma) ** 2) / 2)), sum = K.reduce((a, b) => a + b, 0);
    const lauf = (B: Float32Array, dx: number, dy: number) => { const C = new Float32Array(B.length); for (let y = 0; y < GR; y++) for (let x = 0; x < GR; x++) { let s = 0; for (let q = -r; q <= r; q++) { const xx = x + q * dx, yy = y + q * dy; if (xx >= 0 && yy >= 0 && xx < GR && yy < GR) s += K[q + r] * B[yy * GR + xx]; } C[y * GR + x] = s / sum; } return C; };
    const A2 = lauf(lauf(B.map((q, i) => q * W[i]), 1, 0), 0, 1); if (!norm) return A2; const W2 = lauf(lauf(W, 1, 0), 0, 1); return A2.map((q, i) => (W2[i] > 1e-3 ? q / W2[i] : 0));
  };
  const texel = mm / zahl, fein = weich(A, W, 0.0052 / texel), grob = weich(A, W, 0.014 / texel), eins = new Float32Array(GR * GR).fill(1), deckung = weich(W, eins, 3, false);
  console.log(g, 'Relief:', (1000 * texel).toFixed(2), 'mm je Texturpunkt');
  // an den Nähten der UV-Karte auslaufen lassen, sonst springt das Relief dort; einzelne tiefe Gruben weich begrenzen
  const relief = Uint8Array.from(fein, (q, i) => { const x = W[i] ? q - grob[i] : 0; return Math.round(klemme(128 + glatt(0.55, 0.97, deckung[i]) * F[i] * x / (1 + Math.abs(x) / 0.0025) / RELIEF_STUFE, 0, 255)); });
  return { form: roh, relief };
}
