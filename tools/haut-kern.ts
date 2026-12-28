// Haut-Bäcker: spannt die Haut über das trainierte Muskelmodell.
//   1. Körper und Muskeln beim Muskelstand FORM_MU rechnen – genau wie die App.
//   2. Von jedem Punkt des feinen Hautnetzes senkrecht nach innen auf die Muskeln schauen: Höhe der Muskeloberfläche über der Haut.
//   3. Schmale Furchen überspannen (Haut liegt nicht in jeder Faserlücke auf), glätten, Haut- und Fettschicht dazu → Hautform.
//   4. Brust: Der Muskel der Vorlage trägt außen-unten am meisten auf – unter der Haut sähe das hängend aus. Die Brust wird
//      deshalb als gewölbte Platte geformt: Umriss vom Muskel, Höhe und Ränder nach Maß, Rinne am Brustbein bleibt.
//   5. Arm: Schulter als runde Kappe, keine Einschnürung zwischen Schulter und Bizeps/Trizeps, weiche Ellenbeuge.
//   6. Rücken: Rinne über der Wirbelsäule zwischen den Säulen der Rückenstrecker, gewölbte Schulterblattmuskeln und Latissimus.
//   7. Verschattung der so geformten Haut (Furchen zwischen den Muskeln).
//   8. Was feiner ist als das Netz (Sehnenzüge am Bauch, Muskelränder), kommt als Relief in eine Textur.
import fs from 'node:fs';
import { entpacke } from '../src/avatar/daten';
import { FORM_MU, FORM_STUFE, HautVerformer, verfeinere } from '../src/avatar/hautnetz';
import { hautZone } from '../src/avatar/hautzone';
import { Verformer } from '../src/avatar/morph';
import { entpackeMuskeln, MuskelVerformer } from '../src/avatar/muskelnetz';
import { poseMatrizen } from '../src/avatar/pose';
import { feldStaerken, stoffFeld, wachstumsFelder } from '../src/avatar/wachstum';
import { ANZAHL_EINHEITEN, einheitIndex, SEITEN } from '../src/engine/muskeln';
import { OMEGA_ATHLETISCH } from '../src/engine/simulation';
import { KOERPERFORMEN, MU_START } from '../src/store/profil';
import { basis, glatt, halbkugel, klemme, nachbarn, punkt, Strahlbaum, type V3 } from './muskel-geometrie';

const HAUTDICKE = 0.0025;         // Haut mit wenig Fett über dem Muskel
const VOR = 0.045, TIEFE = 0.095; // Strahl: Start vor der Haut, Länge
const BRUST_HOEHE = { m: 0.012, w: 0.008 };   // Wölbung der Brustplatte über dem Brustbein beim Muskelstand FORM_MU
const SCHULTER_HOEHE = { m: 0.007, w: 0.004 };   // zusätzliche Wölbung der Schulterkappe
// Rücken in Metern: Tiefe der Rinne, Höhe der Rückenstrecker, Wölbung von Schulterblattmuskeln und Latissimus
const RUECKEN = { m: { rinne: 0.013, strecker: 0.004, blatt: 0.007, lat: 0.005 }, w: { rinne: 0.009, strecker: 0.002, blatt: 0.004, lat: 0.003 } };
const SCHULTER_MULDE = { m: 0.011, w: 0.006 };
const ARM_ABZUG = { m: 0.0045, w: 0.003 };
// Brustwarze in der Ruhehaltung (x, y in Metern), gemessen in den Hauttexturen haut-<m|w>-hell.jpg über die UV-Karte
const BRUSTWARZE = { m: [0.103, 1.305], w: [0.108, 1.213] };
export const RELIEF_STUFE = 7e-5;

export function backeHaut(g: 'm' | 'w', muskelBin: ArrayBuffer, GR = 1024): { form: Buffer; relief: Uint8Array } {
  const daten = entpacke(JSON.parse(fs.readFileSync(`public/modelle/koerper-${g}.json`, 'utf8'))), k = daten.koerper, G = daten.gelenke, sk = daten.skelett!;
  const M = poseMatrizen(sk), v = new Verformer(k), netz = entpackeMuskeln(muskelBin), mv = new MuskelVerformer(netz, daten, M);
  const mu = new Float32Array(ANZAHL_EINHEITEN).fill(FORM_MU), MU0 = MU_START, om = OMEGA_ATHLETISCH, om0 = KOERPERFORMEN.mittel.omega[g];   // Körper wie in der App: mittlere Form, bis »definiert« abgenommen
  v.setzePose(daten.haut, M); v.setzeFelder([...feldStaerken(wachstumsFelder(daten), mu, MU0), { feld: stoffFeld(daten), L: 1, R: 1 }]); v.verforme(() => FORM_MU, om, { mu: MU0, omega: om0 });
  // Brustmuskel hier ohne eigenes Wachstum: seine Wölbung kommt unten als geformte Platte dazu
  const deltaE = new Set(['delt_v', 'delt_s', 'delt_h'].flatMap(id => SEITEN.map(s => einheitIndex(id, s)))), brustE = new Set(['brust_u', 'brust_o'].flatMap(id => SEITEN.map(s => einheitIndex(id, s)))), muM = mu.slice(); for (const e of brustE) muM[e] = netz.bindung.mu;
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
  const brustRoh = new Float32Array(n), deltaRoh = new Float32Array(n), bauchRoh = new Float32Array(n), bauchE = new Set(SEITEN.map(s => einheitIndex('bauch_g', s))), blattRoh = new Float32Array(n), blattE = new Set(SEITEN.map(s => einheitIndex('rotatoren', s))), latRoh = new Float32Array(n), latE = new Set(SEITEN.map(s => einheitIndex('lat', s)));
  for (let i = 0; i < n; i++) if (zone[i] < 0.98) { H[i] = hoehe(punkt(hv.pos, i), punkt(hv.nor, i), arm[i]); if (treffer >= 0 && deltaE.has(netz.einheit[treffer])) deltaRoh[i] = 1; if (treffer >= 0 && bauchE.has(netz.einheit[treffer])) bauchRoh[i] = 1; if (treffer >= 0 && blattE.has(netz.einheit[treffer])) blattRoh[i] = 1; if (treffer >= 0 && latE.has(netz.einheit[treffer]) && netz.art[4 * treffer] > 200) latRoh[i] = 1; if (treffer >= 0 && brustE.has(netz.einheit[treffer])) brustRoh[i] = 1 - glatt(0.5, 0.95, netz.art[4 * treffer + 3] / 255); }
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
  const vorn = (i: number) => arm[i] < 0.3 && Z[i] > mk.schulter[2], kante = (x: number) => yW - 0.03 + 0.016 * (1 - glatt(0.008, 0.07, x)) + 0.07 * glatt(xW - 0.022, xW + 0.06, x), yU = frau ? ys[Math.floor(0.03 * ys.length)] : kante(0);
  if (!frau) for (const i of frei) if (vorn(i) && X[i] > 0.012 && X[i] < xW + 0.06 && Y[i] > kante(X[i]) && Y[i] < yW + 0.06) brustRoh[i] = 1;
  // gerade Innenkante neben dem Brustbein; der gezackte Muskelursprung der Vorlage gäbe ein Zickzack in der Rinne
  if (!frau) for (const i of frei) if (vorn(i) && X[i] < 0.03 && Y[i] > kante(0) && Y[i] < yO - 0.015) brustRoh[i] = glatt(0.004, 0.02, X[i]);
  // weicher Umriss (Gauß über 9 mm): Der Rand steigt über knapp 2 cm an. Das Brustbein füllt sich zu einem Fünftel, die Rinne bleibt.
  // Oben am Schlüsselbein ist die Platte flacher als in der unteren Hälfte.
  const bauchM = gauss(bauchRoh, 0.006), brustM = gauss(brustRoh, 0.012), platte = brustM.map(m => glatt(0.1, 0.92, m)), inPlatte = frei.filter(i => brustM[i] > 0.05);
  const brustbein = (i: number) => (vorn(i) ? (1 - glatt(0, 0.04, X[i])) * glatt(yU - 0.03, yU + 0.03, Y[i]) * (1 - glatt(yO - 0.02, yO + 0.01, Y[i])) : 0);
  const kuppel = (i: number) => {
    return BRUST_HOEHE[g] * Math.min(1, platte[i] + 0.2 * brustbein(i)) * (0.45 + 0.55 * glatt(0, 0.5, (yO - Y[i]) / (yO - yU))) * (1 - 0.7 * achsel(i)) * (frau ? 1 - 0.6 * stoff(i) : 1);
  };
  // unter der Platte die übrigen Muskeln einebnen (oberste Reihe des geraden Bauchmuskels, Zacken), sonst drücken sie sich als Beulen durch
  const eben = gauss(glattH, 0.022, inPlatte);
  console.log(g, 'Brustplatte:', inPlatte.length, 'Punkte, Höhe', (100 * yU).toFixed(1), 'bis', (100 * yO).toFixed(1), 'cm');
  const form = new Float32Array(n); for (const i of frei) if (!Number.isNaN(glattH[i])) { const f = klemme((glattH[i] + Math.max(platte[i], brustbein(i)) * (eben[i] - glattH[i]) + HAUTDICKE) * folgt(i), -0.02, 0.03); form[i] = f + stoff(i) * (Math.max(f, 0) - f) + kuppel(i); }   // Stoff sinkt nicht in die Leiste ein
  // Glättet die fertige Oberfläche (Körperform + Aufschlag), nicht nur den Aufschlag: entfernt Falten, die schon die Körperform mitbringt.
  // 2·G − G·G statt G hält Rundungen in ihrer Größe, sonst würde der Arm beim Glätten dünner.
  const glaetteFlaeche = (liste: number[], stark: (i: number) => number, s: number) => {
    const S = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) S[3 * i + d] = hv.pos[3 * i + d] + form[i] * hv.nor[3 * i + d];
    const nah = new Set(liste), weit = new Set<number>(liste); const U = new Map<number, [number[], number[]]>();
    for (const i of liste) { const l = umfeld(i, 2.2 * s); U.set(i, [l, l.map(j => Math.exp(-((abst(i, j) / s) ** 2) / 2))]); for (const j of l) weit.add(j); }
    const G1 = (A: Float32Array) => { const B = A.slice(); for (const i of nah) { const [l, g] = U.get(i)!; let w = 0, x = 0, y = 0, z = 0; l.forEach((j, q) => { const e = g[q]; w += e; x += e * A[3 * j]; y += e * A[3 * j + 1]; z += e * A[3 * j + 2]; }); B[3 * i] = x / w; B[3 * i + 1] = y / w; B[3 * i + 2] = z / w; } return B; };
    const A = G1(S), B = G1(A);
    for (const i of liste) { let d = 0; for (let k = 0; k < 3; k++) d += (2 * A[3 * i + k] - B[3 * i + k] - S[3 * i + k]) * hv.nor[3 * i + k]; form[i] = klemme(form[i] + stark(i) * d, -0.03, 0.03); }
  };
  // ---- Rücken ---- hr: Höhe am Rumpf, 0 = Becken, 1 = Halsansatz
  const RM = RUECKEN[g], hr = (i: number) => (Y[i] - rumpf(0)) / (rumpf(1) - rumpf(0)), hinten = (i: number) => (Z[i] < G['pelvis'][2] + 0.01 ? (1 - glatt(0.2, 0.5, arm[i])) * glatt(0.15, 0.55, -hv.nor[3 * i + 2]) : 0);   // Z: sonst zählt die Innenseite des Bauchnabels mit
  const mitte = (i: number) => hinten(i) * Math.exp(-((X[i] / 0.05) ** 4)) * glatt(0.0, 0.08, hr(i)) * (1 - glatt(0.95, 1.05, hr(i)));
  const blattM = gauss(blattRoh, 0.009), latM = gauss(latRoh, 0.013);
  for (const i of frei) { const h0 = hinten(i); if (h0 > 0) form[i] += RM.blatt * h0 * glatt(0.2, 0.85, blattM[i]) + RM.lat * h0 * glatt(0.2, 0.9, latM[i]); }
  // Taille: Die Körperform lässt den Latissimus wie ein Regalbrett enden; in echt läuft er schräg zur Taille aus
  const taille = (i: number) => (1 - glatt(0.2, 0.5, arm[i])) * (Z[i] < G['pelvis'][2] + 0.07 ? 1 - glatt(G['pelvis'][2] + 0.02, G['pelvis'][2] + 0.07, Z[i]) : 0) * glatt(0.04, 0.16, hr(i)) * (1 - glatt(0.5, 0.7, hr(i)));
  const tailleP = frei.filter(i => taille(i) > 0.03); glaetteFlaeche(tailleP, i => 0.9 * taille(i), 0.034);
  // Rinne: Die Körperform hat dort eine breite, ungleich tiefe Mulde (17 bis 27 mm). Echte Rücken haben zwei Säulen dicht neben der
  // Wirbelsäule und dazwischen eine schmale Furche. Profil nach Maß: Höhe der Säule bei 3,5 bis 5,5 cm, längs geglättet, bis zur Mitte
  // durchgezogen und darin die Furche.
  const nachHinten = (i: number) => -hv.pos[3 * i + 2] - form[i] * hv.nor[3 * i + 2], NB = 90, stufe = (t: number) => klemme((t + 0.1) / 1.25) * (NB - 1);
  const saeule = (() => { const a = new Float64Array(NB), w = new Float64Array(NB); for (const i of frei) { if (X[i] < 0.034 || X[i] > 0.056 || hinten(i) < 0.5) continue; const q = stufe(hr(i)), z = nachHinten(i); for (let b = 0; b < NB; b++) { const e = Math.exp(-(((b - q) / 3) ** 2) / 2); if (e > 1e-4) { a[b] += e * z; w[b] += e; } } } return Array.from(a, (x, b) => (w[b] > 0.05 ? x / w[b] : NaN)); })();
  for (const i of frei) {
    const t = hr(i), b = hinten(i) * (1 - glatt(0.036, 0.054, X[i])) * glatt(0.0, 0.1, t) * (1 - glatt(0.88, 1.02, t)); if (b <= 0) continue;
    const q = stufe(t), q0 = Math.min(NB - 2, Math.floor(q)), sz = saeule[q0] + (q - q0) * (saeule[q0 + 1] - saeule[q0]); if (Number.isNaN(sz)) continue;
    const unten = 1 - glatt(0.35, 0.65, t), ziel = sz + RM.strecker * unten * Math.exp(-(((X[i] - 0.033) / 0.014) ** 2)) - RM.rinne * (0.75 + 0.25 * unten) * Math.exp(-((X[i] / (0.011 + 0.003 * unten)) ** 2));
    form[i] += b * (klemme((ziel + hv.pos[3 * i + 2]) / Math.max(0.5, -hv.nor[3 * i + 2]), -0.03, 0.03) - form[i]);
  }
  // Mulde am Schultereck: zwischen Nackenmuskel und Schulterkappe fällt die Kontur kurz ab, statt als Rampe durchzulaufen
  for (const i of frei) { const oben = glatt(0.1, 0.55, hv.nor[3 * i + 1]), dx = (X[i] - mk.schulter[0] + 0.04) / 0.024, dy = (Y[i] - mk.schulter[1] - 0.035) / 0.04; form[i] -= SCHULTER_MULDE[g] * oben * Math.exp(-(dx * dx + dy * dy)); }
  // Achselfalte: weich, sonst schneidet sich die Haut dort selbst
  const achselP = frei.filter(i => achsel(i) > 0.05), weichF = gauss(form, 0.016, achselP); for (const i of achselP) form[i] += 0.8 * achsel(i) * (weichF[i] - form[i]);
  // ---- Arm ---- Lage je Punkt in der Ruhehaltung: t = Schulter (0) bis Ellbogen (1), Winkel um die Armachse
  const E0 = G['l-elbow'], S0 = mk.schulter, ax: V3 = [E0[0] - S0[0], E0[1] - S0[1], E0[2] - S0[2]], aL = Math.hypot(...ax), au = ax.map(x => x / aL) as V3, [ae, af] = basis(au);
  const armT = (i: number) => ((X[i] - S0[0]) * au[0] + (Y[i] - S0[1]) * au[1] + (Z[i] - S0[2]) * au[2]) / aL;
  // Schulterkappe: am höchsten eine Handbreit unter der Schulterecke, zum Ansatz am Oberarm auslaufend
  const deltaM = gauss(deltaRoh, 0.011);
  for (const i of frei) { const t = armT(i); form[i] += SCHULTER_HOEHE[g] * glatt(0.2, 0.9, deltaM[i]) * glatt(-0.22, 0.12, t) * (1 - glatt(0.22, 0.5, t)); }
  // Einschnürung füllen: Halbmesser je Winkelsektor über t; zwischen Schulter und dickster Stelle des Oberarms darf er nicht unter die
  // Verbindungslinie der Nachbarn fallen (obere konvexe Hülle). Bei echten Armen läuft die Schulter ohne Absatz in Bizeps und Trizeps über.
  const rq = [0, 1, 2].map(d => fort(Float32Array.from({ length: k.punkte }, (_, i) => (d ? v.ruhe[3 * i + d] : Math.abs(v.ruhe[3 * i]))))), SEK = 12, NT = 28, T0 = 0.1, T1 = 0.72;
  const lage = (i: number) => { const p = [rq[0][i] - S0[0], rq[1][i] - S0[1], rq[2][i] - S0[2]], q = p[0] * au[0] + p[1] * au[1] + p[2] * au[2], r = p.map((x, d) => x - q * au[d]), a = r[0] * ae[0] + r[1] * ae[1] + r[2] * ae[2], b = r[0] * af[0] + r[1] * af[1] + r[2] * af[2]; return { t: q / aL, w: (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1 * SEK, r: Math.hypot(a, b) + form[i] }; };
  const armP = frei.filter(i => arm[i] > 0.35 && armT(i) > T0 - 0.05 && armT(i) < T1 + 0.05).map(i => ({ i, ...lage(i) }));
  const huelle = Array.from({ length: SEK }, (_, s) => {
    const R = Array.from({ length: NT }, (_, q) => { const t = T0 + (T1 - T0) * q / (NT - 1); let a = 0, w = 0; for (const p of armP) { const dw = Math.min(Math.abs(p.w - s), SEK - Math.abs(p.w - s)), g2 = Math.exp(-((dw / 0.7) ** 2) - ((p.t - t) / 0.03) ** 2); a += g2 * p.r; w += g2; } return w > 0.05 ? a / w : NaN; });
    const O = R.map((x, q) => { let m = x; for (let a = 0; a < q; a++) for (let b = q + 1; b < NT; b++) if (!Number.isNaN(R[a]) && !Number.isNaN(R[b])) m = Math.max(m, R[a] + (R[b] - R[a]) * (q - a) / (b - a)); return m; });
    return R.map((x, q) => (Number.isNaN(x) ? 0 : O[q] - x));
  });
  const fuell = new Float32Array(n);
  for (const p of armP) {
    const q = klemme((p.t - T0) / (T1 - T0)) * (NT - 1), q0 = Math.min(NT - 2, Math.floor(q)), s0 = Math.floor(p.w) % SEK, s1 = (s0 + 1) % SEK, fw = p.w - Math.floor(p.w), z = (s: number) => huelle[s][q0] + (q - q0) * (huelle[s][q0 + 1] - huelle[s][q0]);
    fuell[p.i] = Math.min(0.016, 0.9 * ((1 - fw) * z(s0) + fw * z(s1))) * glatt(0.35, 0.7, arm[p.i]);
  }
  // Mit der Füllung würde der Oberarm insgesamt zu dick: einen Teil gleichmäßig zurücknehmen, die Form bleibt
  for (const p of armP) fuell[p.i] -= ARM_ABZUG[g] * glatt(0.3, 0.45, p.t) * glatt(0.35, 0.7, arm[p.i]);
  for (const i of frei) if (arm[i] > 0.5 && armT(i) >= T1 + 0.05) fuell[i] -= ARM_ABZUG[g] * (1 - glatt(0.75, 0.95, armT(i)));
  const fuellG = gauss(fuell, 0.01); let fm = 0; for (const i of frei) { form[i] += fuellG[i]; fm = Math.max(fm, fuellG[i]); }
  // Ansatz der Schulter am Oberarm: kein harter Rand, sonst wirkt die Schulter wie aufgesetzt
  const ansatz = (i: number) => (arm[i] > 0.4 ? glatt(0.12, 0.28, armT(i)) * (1 - glatt(0.6, 0.78, armT(i))) : 0), ansatzP = frei.filter(i => ansatz(i) > 0.01);
  glaetteFlaeche(ansatzP, i => 0.45 * ansatz(i), 0.016);
  // Ellenbeuge: Der Bizeps läuft flach in den Unterarm aus; ohne Glättung entsteht dort ein scharfes V
  const beuge = (i: number) => (arm[i] > 0.5 ? glatt(0.72, 0.9, armT(i)) * (1 - glatt(1.08, 1.3, armT(i))) : 0), beugeP = frei.filter(i => beuge(i) > 0.01);
  glaetteFlaeche(beugeP, i => 0.85 * beuge(i), 0.019);
  // Achselfalten: Zwischen hängendem Arm und Rumpf klafft bei der Körperform ein Spalt, in den man hineinsieht, und die Innenseite des
  // Arms ist zerknittert. In echt liegt Haut auf Haut. Abstand zur gegenüberliegenden Haut messen (Arm gegen Rumpf und umgekehrt),
  // dort glätten und beide Seiten je zur Hälfte aufeinander zu wölben.
  const TSA: number[] = [], TSR: number[] = [], DG = h.dreieckeG;
  for (let t = 0; t < DG.length; t += 3) { const a = (arm[DG[t]] + arm[DG[t + 1]] + arm[DG[t + 2]]) / 3; (a > 0.5 ? TSA : TSR).push(DG[t], DG[t + 1], DG[t + 2]); }
  const flaeche = () => { const S = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) S[3 * i + d] = hv.pos[3 * i + d] + form[i] * hv.nor[3 * i + d]; return S; };
  const spalt = () => {      // Abstand entlang der Normalen bis zur Gegenseite, 1 = weiter als 6 cm
    const S = flaeche(), bA = new Strahlbaum(S, TSA), bR = new Strahlbaum(S, TSR), A = new Float32Array(n).fill(1);
    for (const i of frei) { if (Y[i] < mk.schulter[1] - 0.3 || Y[i] > mk.schulter[1] + 0.02 || X[i] < 0.08) continue; const p = punkt(S, i), N = punkt(hv.nor, i), l = (arm[i] > 0.5 ? bR : bA).strahl([p[0] - 0.004 * N[0], p[1] - 0.004 * N[1], p[2] - 0.004 * N[2]], N, 0.064, 1e-5, false, true); if (l !== Infinity) A[i] = Math.max(0, l - 0.004); }
    return A;
  };
  const kontakt = gauss(spalt().map(x => 1 - glatt(0.02, 0.05, x)), 0.01), kontaktP = frei.filter(i => kontakt[i] > 0.03);
  glaetteFlaeche(kontaktP, i => 0.95 * Math.min(1, 1.6 * kontakt[i]), 0.018);
  const zuW = gauss(spalt().map(x => 0.5 * Math.min(x, 0.03) * (1 - glatt(0.014, 0.038, x))), 0.009, kontaktP); for (const i of kontaktP) form[i] = klemme(form[i] + zuW[i], -0.03, 0.031);
  console.log(g, 'Achsel:', kontaktP.length, 'Punkte Haut an Haut');
  // Übergang Rücken → Arm (hintere Achselfalte): Die Körperform hat dort eine Stufe von 3 cm mit einem Tal davor. In echt füllen großer
  // Rundmuskel und langer Trizepskopf den Übergang zu einer Schräge; erst nach unten hin vertieft sich darin die Falte zwischen Arm und
  // Rücken. Sollfläche von hinten gesehen: weiche Überleitung vom Latissimus zur Armrückseite, abzüglich der Falte.
  const kx = mk.schulter[0] / 0.193, ky = daten.groesse / 1.79, xa = 0.146 * kx, xb = 0.216 * kx, xf = 0.176 * kx, tiefer = (i: number) => (mk.schulter[1] - hv.pos[3 * i + 1]) / ky;
  const fenster = (i: number) => { const x = Math.abs(hv.pos[3 * i]), d = tiefer(i); return glatt(xa - 0.012, xa + 0.008, x) * (1 - glatt(xb - 0.006, xb + 0.016, x)) * glatt(0.01, 0.05, d) * (1 - glatt(0.165, 0.215, d)) * glatt(-0.35, 0.05, -hv.nor[3 * i + 2]); };
  const fensterP = frei.filter(i => fenster(i) > 0.02 && hv.pos[3 * i + 2] < mk.schulter[2] + 0.03);
  glaetteFlaeche(fensterP, i => 0.9 * fenster(i), 0.016);
  for (let runde = 0; runde < 5; runde++) {
    const S = flaeche(), B = new Strahlbaum(S, DG), tief = (x: number, y: number) => { let q = 0, w = 0; for (const dy of [-0.008, 0, 0.008]) { const l = B.strahl([x, y + dy, -0.6], [0, 0, 1], 1.2); if (l !== Infinity) { q += 0.6 - l; w++; } } return w ? q / w : NaN; };
    const roh = new Float32Array(n);
    for (const i of fensterP) {
      const x = Math.abs(S[3 * i]), y = S[3 * i + 1], zL = tief(xa, y), zA = tief(xb, y); if (Number.isNaN(zL) || Number.isNaN(zA)) continue;
      const d = tiefer(i), falte = 0.012 * glatt(0.07, 0.19, d) * Math.exp(-(((x - xf) / 0.009) ** 2)), soll = zL + (zA - zL) * glatt(xa, xb, x) - falte, fehlt = soll + S[3 * i + 2];
      if (fehlt > 0) roh[i] = Math.min(0.012, fehlt) * fenster(i) * klemme(0.45 - hv.nor[3 * i + 2], 0, 1);
    }
    const G2 = gauss(roh, 0.006, fensterP); for (const i of fensterP) form[i] = klemme(form[i] + 0.7 * G2[i], -0.03, 0.031);
  }
  console.log(g, 'Achselfalte hinten:', fensterP.length, 'Punkte, Aufschlag bis', (1000 * Math.max(...fensterP.map(i => form[i]))).toFixed(0), 'mm');
  // Wade: läuft weich in die Achillessehne aus; Körperform und Muskelende gäben dort eine Kante wie einen Sockenbund
  const wade = (i: number) => { const t = (G['l-knee'][1] - Y[i]) / (G['l-knee'][1] - G['l-ankle'][1]); return arm[i] < 0.1 ? glatt(0.3, 0.46, t) * (1 - glatt(0.86, 0.98, t)) * (1 - zone[i]) : 0; };
  glaetteFlaeche(frei.filter(i => wade(i) > 0.02), i => 0.9 * wade(i), 0.024);
  console.log(g, 'Arm:', armP.length, 'Punkte, Einschnürung bis', (1000 * fm).toFixed(1), 'mm gefüllt,', beugeP.length, 'Punkte in der Ellenbeuge geglättet');
  const formG = gauss(form, 0.006);
  // Stoff überspannt auch größere Mulden (Leiste, zwischen den Gesäßhälften)
  const formS = gauss(formG, 0.02); for (const i of frei) formG[i] += stoff(i) * (formS[i] - formG[i]);
  const st = [...frei].map(i => formG[i]).sort((a, b) => a - b), qn = (p: number) => (1000 * st[Math.floor(p * (st.length - 1))]).toFixed(1);
  console.log(g, `Hautform: ${n} Punkte, ${h.dreiecke.length / 3} Dreiecke; Versatz mm 1/10/50/90/99 %:`, qn(0.01), qn(0.1), qn(0.5), qn(0.9), qn(0.99), '; ohne Treffer', frei.filter(i => Number.isNaN(H[i])).length);
  // Spitze der hinteren Achselfalte: Die Haut deckt den Achselbogen von hinten ab. Punkte im Fenster, die bis 4 cm vor der Sollfläche
  // liegen, rücken ein Stück nach unten und dann genau nach hinten auf die Sollfläche – frei verschoben, weil ihre Normalen zur Seite zeigen.
  const S1 = (() => { const S = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let d = 0; d < 3; d++) S[3 * i + d] = hv.pos[3 * i + d] + formG[i] * hv.nor[3 * i + d]; return S; })();
  const B1 = new Strahlbaum(S1, DG), rand1 = (x: number) => { const Q = Array.from({ length: 41 }, (_, q) => { const y = mk.schulter[1] + (0.03 - 0.007 * q) * ky, l = B1.strahl([x, y, -0.6], [0, 0, 1], 1.2); return l === Infinity ? NaN : 0.6 - l; }); const G3 = Q.map((_, q) => { let a = 0, w = 0; for (let p = 0; p < Q.length; p++) if (!Number.isNaN(Q[p])) { const e = Math.exp(-(((p - q) / 1.6) ** 2) / 2); a += e * Q[p]; w += e; } return w > 0.3 ? a / w : NaN; }); return (y: number) => { const q = klemme((0.03 - (y - mk.schulter[1]) / ky) / 0.007, 0, 39.999), q0 = Math.floor(q); return G3[q0] + (q - q0) * (G3[q0 + 1] - G3[q0]); }; };
  const zL1 = rand1(xa), zA1 = rand1(xb), soll1 = (x: number, y: number) => { const d = (mk.schulter[1] - y) / ky; return zL1(y) + (zA1(y) - zL1(y)) * glatt(xa, xb, x) - 0.009 * glatt(0.075, 0.17, d) * Math.exp(-(((x - xf) / 0.008) ** 2)); };
  const S2 = S1.slice(), stark1 = new Float32Array(n), spanneP: number[] = [];
  for (const i of frei) {
    const x = Math.abs(S1[3 * i]), y = S1[3 * i + 1], d = (mk.schulter[1] - y) / ky, sg = soll1(x, y); if (Number.isNaN(sg) || d < 0.005 || d > 0.2) continue;
    const vor = sg + S1[3 * i + 2], q = glatt(xa - 0.006, xa + 0.012, x) * (1 - glatt(xb - 0.012, xb + 0.006, x)) * (1 - glatt(0.028, 0.045, vor)) * glatt(0.01, 0.04, d) * (1 - glatt(0.15, 0.19, d));
    if (q < 0.01) continue; spanneP.push(i); stark1[i] = q;
    const ab = 0.024 * ky * q * Math.exp(-(((x - xf) / 0.022) ** 2) - ((d - 0.085) / 0.045) ** 2), y2 = y - ab, z2 = soll1(x, y2);
    S2[3 * i + 1] = y2; S2[3 * i + 2] = -Math.max(-S1[3 * i + 2], -S1[3 * i + 2] + q * (z2 + S1[3 * i + 2]));
  }
  // Arm- und Rückenhaut überlappen in der Falte um gut einen Zentimeter, damit kein Schlitz offen bleibt
  const quer = new Float32Array(n); for (const i of spanneP) { const x = Math.abs(S1[3 * i]), d = (mk.schulter[1] - S1[3 * i + 1]) / ky; quer[i] = stark1[i] * (1 - 2 * glatt(0.35, 0.65, arm[i])) * 0.007 * Math.exp(-(((x - xf) / 0.016) ** 2)) * glatt(0.045, 0.075, d) * (1 - glatt(0.15, 0.19, d)); }
  // Innenseite des Arms: liegt am Rumpf, Knitterfalten der Körperform dort glätten
  for (const i of frei) {
    const d = (mk.schulter[1] - S1[3 * i + 1]) / ky, q = glatt(0.5, 0.8, arm[i]) * glatt(0.1, 0.5, hv.pos[3 * i] >= 0 ? -hv.nor[3 * i] : hv.nor[3 * i]) * glatt(0.1, 0.15, d) * (1 - glatt(0.3, 0.36, d));
    if (q > 0.02) { if (!stark1[i]) spanneP.push(i); stark1[i] = Math.max(stark1[i], q); }
  }
  for (let runde = 0; runde < 9; runde++) { const A = S2.slice(); for (const i of spanneP) { const l = nb[i], w = 0.45 * stark1[i]; for (let d = 0; d < 3; d++) { let m = 0; for (const j of l) m += A[3 * j + d]; S2[3 * i + d] += w * (m / l.length - A[3 * i + d]); } } }
  for (const i of spanneP) S2[3 * i] += quer[i] * Math.sign(S1[3 * i]);
  const wegI: number[] = [], wegV: number[] = []; let wegM = 0;
  for (const i of spanneP) { const q = [0, 1, 2].map(d => S2[3 * i + d] - S1[3 * i + d]), L = Math.hypot(...q); if (L < 0.0004) continue; const f = Math.min(1, 0.031 / L); wegM = Math.max(wegM, L); wegI.push(i); wegV.push(...q.map(x => klemme(Math.round(f * x / FORM_STUFE), -127, 127))); }
  console.log(g, 'Achselfalte hinten, frei verschoben:', wegI.length, 'Punkte, bis', (1000 * wegM).toFixed(0), 'mm');
  // Verschattung der trainierten Haut im Nahbereich: je Punkt der freie Anteil einer Halbkugel
  const tv = new HautVerformer(h); tv.verforme(v.pos, v.nor, formG, { nr: Uint32Array.from(wegI), weg: Float32Array.from(wegV, x => x * FORM_STUFE), staerke: new Float32Array(n).fill(1) });
  const tb = new Strahlbaum(tv.pos, h.dreieckeG), HK = halbkugel(96), WEIT = 0.05, frei01 = new Float32Array(n).fill(1);
  for (const i of frei) {
    const N = punkt(tv.nor, i), [a, b] = basis(N), p = punkt(tv.pos, i), o: V3 = [p[0] + 0.0012 * N[0], p[1] + 0.0012 * N[1], p[2] + 0.0012 * N[2]]; let s = 0;
    for (const r of HK) { const l = tb.strahl(o, [0, 1, 2].map(d => r[0] * a[d] + r[1] * b[d] + r[2] * N[d]) as V3, WEIT); s += l === Infinity ? 1 : l / WEIT; }
    frei01[i] = s / HK.length;
  }
  const schatten = gauss(frei01, 0.012);
  // Im Inneren der Achselfalte ist es dunkel: wie weit liegt der Punkt hinter der Sollfläche (von hinten gesehen verdeckt)?
  const falteT = new Float32Array(n); for (const i of frei) { const x = Math.abs(tv.pos[3 * i]), y = tv.pos[3 * i + 1], d = (mk.schulter[1] - y) / ky, sg = soll1(x, y); if (Number.isNaN(sg) || x < xa + 0.004 || x > xb + 0.02 || d < 0.03 || d > 0.2) continue; const vor = sg + tv.pos[3 * i + 2]; falteT[i] = glatt(0.003, 0.012, vor) * (1 - glatt(0.05, 0.075, vor)) * glatt(0.03, 0.06, d); }   // vor > 7 cm: vordere Achsel und Brust
  const falteG = gauss(falteT, 0.004);
  const m0 = wegI.length, roh = Buffer.alloc(8 + 2 * n + 7 * m0); roh.writeUInt32LE(n, 0); roh.writeUInt32LE(m0, 4 + 2 * n);
  wegI.forEach((i, q) => roh.writeUInt32LE(i, 8 + 2 * n + 4 * q)); wegV.forEach((x, q) => roh.writeInt8(x, 8 + 2 * n + 4 * m0 + q));
  for (let i = 0; i < n; i++) { roh.writeInt8(klemme(Math.round(formG[i] / FORM_STUFE), -127, 127), 4 + i); roh.writeUInt8(Math.round(255 * (1 - Math.max(Math.min(0.3, 0.7 * (1 - schatten[i])) * folgt(i), 0.95 * Math.min(1, 1.3 * falteG[i])))), 4 + n + i); }

  // ---- Feinrelief als Textur ----
  const A = new Float32Array(GR * GR), W = new Float32Array(GR * GR), F = new Float32Array(GR * GR), T = h.dreiecke; let mm = 0, zahl = 0;
  const fo = Float32Array.from({ length: n }, (_, i) => folgt(i) * (1 - achsel(i)) * (1 - 0.75 * brustkorb(i)) * (1 - 0.8 * stoff(i)) * (1 + 0.9 * glied(i) * (1 - glatt(0.8, 1.05, arm[i] > 0.5 ? armT(i) : 0))) * (1 - 0.85 * platte[i]) * (1 - 0.8 * beuge(i)) * (1 + 0.35 * ansatz(i)) * (1 + 0.9 * bauchM[i]) * (1 - 0.85 * mitte(i)) * (1 - 0.7 * wade(i)) * (1 - Math.min(1, 1.5 * kontakt[i])) * (1 - 0.8 * fenster(i)));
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
