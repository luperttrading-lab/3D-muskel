// Muskel-Bäcker (läuft über tools/muskel-backen.mjs): echte Muskelformen aus BodyParts3D auf unseren Körper bringen.
import fs from 'node:fs';
import path from 'node:path';
import { entpacke, type KoerperDaten } from '../src/avatar/daten';
import { gemeinsameDreiecke } from '../src/avatar/masken';
import { Verformer } from '../src/avatar/morph';
import { hautZone } from '../src/avatar/hautzone';
import { DICKENSCHWUND, DICKE_SOLL } from '../src/avatar/muskelnetz';
import { LOCKER, poseMatrizen } from '../src/avatar/pose';
import { einheitIndex } from '../src/engine/muskeln';
import { TEILE, WIRBEL, type Teil } from './muskel-daten';
import {
  Punktgitter, Strahlbaum, add, basis, cross, dot, glaette, glatt, halbkugel, klemme, kugel, laenge, leseObj, mix, norm, normalenVon, nachbarn, punkt, randPunkte, sub, verdichte, vereinfache, verschweisse, zerschneide, bereit,
  type Netz, type V3,
} from './muskel-geometrie';

export interface Stueck extends Netz { teil: Teil; phi?: Float64Array; sehne?: Float64Array }
export const BINDUNG = { mu: 0.8, omega: 0.5 };   // Körperzustand, auf den die Muskeln eingepasst werden

// ---------- Quelle ----------
let namen: Map<string, string> | null = null;
function datei(ordner: string, name: string): string {
  if (!namen) {
    namen = new Map();
    for (const f of fs.readdirSync(ordner)) {
      if (!f.endsWith('.obj')) continue;
      const fd = fs.openSync(path.join(ordner, f), 'r'), puffer = Buffer.alloc(1200); fs.readSync(fd, puffer, 0, 1200, 0); fs.closeSync(fd);
      const n = /English name : (.*)/.exec(puffer.toString('utf8'))?.[1].trim();
      if (n) { const alt = namen.get(n); namen.set(n, alt ? `${alt}|${f}` : f); }
    }
  }
  const f = namen.get(name);
  if (!f) throw new Error('Fehlt in BodyParts3D: ' + name);
  return f;
}
export function ladeTeil(ordner: string, name: string): Netz {
  const netze = datei(ordner, name).split('|').map(f => leseObj(path.join(ordner, f)));
  const P: number[] = [], T: number[] = [];
  for (const n of netze) { const o = P.length / 3; for (const x of n.P) P.push(x); for (const t of n.T) T.push(t + o); }
  return verschweisse({ P: Float64Array.from(P), T: Uint32Array.from(T) });
}
const punkte = (n: Netz): V3[] => Array.from({ length: n.P.length / 3 }, (_, i) => punkt(n.P, i));
const mitteVon = (p: V3[]): V3 => { const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]; for (const q of p) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]; };

export interface Marken { huefte: V3; knie: V3; knoechel: V3; schulter: V3; ellbogen: V3; hand: V3; ellAchse: V3; handAchse: V3; brustbein: number; schaedel: number }
export function markenQuelle(ordner: string): Marken {
  const L = (n: string) => punkte(ladeTeil(ordner, n));
  const oben = (p: V3[], d: number) => { const y = Math.max(...p.map(q => q[1])); return p.filter(q => q[1] > y - d); };
  const unten = (p: V3[], d: number) => { const y = Math.min(...p.map(q => q[1])); return p.filter(q => q[1] < y + d); };
  const femur = L('Left femur'), hum = L('Left humerus');
  const fo = oben(femur, 0.08), fx = Math.min(...fo.map(q => q[0]));
  const ho = oben(hum, 0.035), hx = Math.min(...ho.map(q => q[0]));
  const epi = unten(hum, 0.035), a = epi.reduce((x, y) => (y[0] < x[0] ? y : x)), c = epi.reduce((x, y) => (y[0] > x[0] ? y : x));
  const talus = L('Left talus'), tm = mitteVon(talus), ty = Math.max(...talus.map(q => q[1]));
  const mh2 = mitteVon(oben(L('Left second metacarpal bone'), 0.015)), mh5 = mitteVon(oben(L('Left fifth metacarpal bone'), 0.015));
  return {
    huefte: kugel(fo.filter(q => q[0] < fx + 0.03)).m, knie: mitteVon(unten(femur, 0.045)), knoechel: [tm[0], ty - 0.01, tm[2]],
    schulter: kugel(ho.filter(q => q[0] < hx + 0.03)).m, ellbogen: mitteVon(epi), hand: mitteVon([...L('Left lunate'), ...L('Left scaphoid'), ...L('Left triquetral')]),
    ellAchse: norm(sub(c, a)), handAchse: norm(sub(mh2, mh5)),   // Ellbogen: innen → außen; Hand: Kleinfinger → Zeigefinger (beide = daumenwärts bei Handfläche nach vorn)
    brustbein: Math.max(...L('Manubrium').map(q => q[1])), schaedel: mitteVon(L('Atlas'))[1],
  };
}

// ---------- Ziel: unser Körper in der lockeren Haltung ----------
export interface Ziel { daten: KoerperDaten; P: Float32Array; N: Float32Array; T: Uint16Array; arm: Float32Array; marken: Marken; matrizen: Float32Array }
export function zielKoerper(g: 'm' | 'w'): Ziel {
  const daten = entpacke(JSON.parse(fs.readFileSync(`public/modelle/koerper-${g}.json`, 'utf8')));
  const v = new Verformer(daten.koerper), M = poseMatrizen(daten.skelett!, LOCKER, 1), sk = daten.skelett!;
  v.setzePose(daten.haut, M);
  v.verforme(() => BINDUNG.mu, BINDUNG.omega);
  const mal = (k: string, p: V3): V3 => { const b = 12 * sk.findIndex(s => s.name === k); return [0, 1, 2].map(r => M[b + 4 * r] * p[0] + M[b + 4 * r + 1] * p[1] + M[b + 4 * r + 2] * p[2] + M[b + 4 * r + 3]) as V3; };
  const G = daten.gelenke, s = G['l-shoulder'], e = G['l-elbow'], h = G['l-hand'];
  const armKnochen = sk.map(k => (/upperarm|lowerarm|hand/.test(k.name) ? 1 : 0));
  const arm = new Float32Array(daten.koerper.punkte);
  for (let i = 0; i < arm.length; i++) for (let k = 0; k < 4; k++) arm[i] += daten.haut!.gew[4 * i + k] * armKnochen[daten.haut!.idx[4 * i + k]];
  // Beugeachse des Ellbogens: Oberarm × Unterarm; bei gebeugtem Arm zeigt sie nach außen/daumenwärts oder umgekehrt
  let achse = norm(cross(sub(mal('upperarm02.L', e), mal('upperarm01.L', s)), sub(mal('upperarm02.L', h), mal('upperarm02.L', e))));
  if (achse[0] < 0) achse = [-achse[0], -achse[1], -achse[2]];
  return {
    daten, P: v.pos, N: v.nor, T: gemeinsameDreiecke(daten.koerper), arm, matrizen: M,
    marken: {
      huefte: G['l-upper-leg'], knie: G['l-knee'], knoechel: G['l-ankle'], schulter: mal('upperarm01.L', s), ellbogen: mal('lowerarm01.L', e), hand: mal('hand.L', h),
      ellAchse: achse, handAchse: norm(sub(mal('hand.L', G['l-finger-2-1']), mal('hand.L', G['l-finger-5-1']))),
      brustbein: G['l-clavicle'][1], schaedel: G['head'][1],
    },
  };
}

// ---------- Grobe Einpassung: Gelenkachsen und Querschnitte ----------
// Je Abschnitt (Rumpf, Oberschenkel, Unterschenkel, Oberarm, Unterarm) wird der Umriss jeder Querschnittscheibe der Quelle auf
// den Umriss derselben Scheibe unseres Körpers gestreckt.
interface Umriss { lo1: number; hi1: number; lo2: number; hi2: number }
interface Rahmen { o: V3; e1: V3; e2: V3 }
const STUFEN = 40;
class Abschnitt {
  private bQ: Umriss[]; private bZ: Umriss[];
  constructor(private a: { q: (t: number) => Rahmen; z: (t: number) => Rahmen; tQ: (p: V3) => number; tZ: (p: V3) => number; t0: number; t1: number }, quelle: V3[], ziel: V3[], private lauf = 4) {
    this.bQ = this.umrisse(quelle, a.q, a.tQ); this.bZ = this.umrisse(ziel, a.z, a.tZ);
  }
  private umrisse(p: V3[], r: (t: number) => Rahmen, tv: (p: V3) => number): Umriss[] {
    const { t0, t1 } = this.a, u: (Umriss | null)[] = Array.from({ length: STUFEN + 1 }, () => null), h = (t1 - t0) / STUFEN;
    for (const q of p) {
      const f = (tv(q) - t0) / h;
      for (let k = Math.ceil(f - 0.8); k <= f + 0.8; k++) {
        if (k < 0 || k > STUFEN) continue;
        const R = r(t0 + k * h), d = sub(q, R.o), x = dot(d, R.e1), y = dot(d, R.e2);
        const b = u[k] ??= { lo1: x, hi1: x, lo2: y, hi2: y };
        b.lo1 = Math.min(b.lo1, x); b.hi1 = Math.max(b.hi1, x); b.lo2 = Math.min(b.lo2, y); b.hi2 = Math.max(b.hi2, y);
      }
    }
    for (let k = 1; k <= STUFEN; k++) u[k] ??= u[k - 1];
    for (let k = STUFEN - 1; k >= 0; k--) u[k] ??= u[k + 1];
    let v = u as Umriss[];
    for (let r2 = 0; r2 < this.lauf; r2++) v = v.map((b, k) => { const c = v[Math.max(0, k - 1)], d = v[Math.min(STUFEN, k + 1)]; const m = (w: keyof Umriss) => (c[w] + 2 * b[w] + d[w]) / 4; return { lo1: m('lo1'), hi1: m('hi1'), lo2: m('lo2'), hi2: m('hi2') }; });
    return v;
  }
  bilde(p: V3): V3 {
    const { t0, t1, q, z, tQ } = this.a, t = tQ(p), f = klemme((t - t0) / (t1 - t0) * STUFEN, 0, STUFEN - 1e-6), k = Math.floor(f), w = f - k;
    const u = (l: Umriss[], s: keyof Umriss) => mix(l[k][s], l[k + 1][s], w);
    const R = q(t), S = z(t), d = sub(p, R.o), x = dot(d, R.e1), y = dot(d, R.e2);
    const g = (v: number, a: 'lo1' | 'lo2', b: 'hi1' | 'hi2') => { const qa = u(this.bQ, a), qb = u(this.bQ, b), za = u(this.bZ, a), zb = u(this.bZ, b); return za + (v - qa) / (qb - qa) * (zb - za); };
    return add(add(S.o, S.e1, g(x, 'lo1', 'hi1')), S.e2, g(y, 'lo2', 'hi2'));
  }
}
const achse = (a: V3, b: V3) => { const u = sub(b, a), l2 = dot(u, u); return { t: (p: V3) => dot(sub(p, a), u) / l2, p: (t: number) => add(a, u, t), u: norm(u) }; };
const quer = (u: V3, w: V3): [V3, V3] => { const e1 = norm(add(w, u, -dot(u, w))); return [e1, cross(u, e1)]; };   // e1 ⟂ Achse in Richtung w

export function grobeEinpassung(q: Marken, zk: Ziel, stuecke: Stueck[]): (s: Stueck, p: V3) => V3 {
  const z = zk.marken, V = (i: number) => punkt(zk.P, i), n = zk.P.length / 3;
  const wahl = (f: (i: number, p: V3) => boolean) => { const l: V3[] = []; for (let i = 0; i < n; i++) { const p = V(i); if (f(i, p)) l.push(p); } return l; };
  const dicht = (s: Stueck): V3[] => { const l = punkte(s); for (let t = 0; t < s.T.length; t += 3) { const a = l[s.T[t]], b = l[s.T[t + 1]], c = l[s.T[t + 2]]; l.push([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]); } return l; };
  const aus = (g: string[]) => stuecke.filter(s => g.includes(s.teil.gruppe) && s.teil.art !== 's').flatMap(dicht);
  // Rumpf: Höhe stückweise linear über Hüfte, Brustbein, Schädelbasis
  const stufQ = [q.huefte[1], q.brustbein, q.schaedel], stufZ = [z.huefte[1], z.brustbein + 0.012, z.schaedel];
  const hoehe = (y: number) => { const k = y < stufQ[1] ? 0 : 1; return stufZ[k] + (y - stufQ[k]) / (stufQ[k + 1] - stufQ[k]) * (stufZ[k + 1] - stufZ[k]); };
  const rahmenR = (y: number): Rahmen => ({ o: [0, y, 0], e1: [1, 0, 0], e2: [0, 0, 1] });
  const beideSeiten = (l: V3[]) => l.concat(l.map(p => [-p[0], p[1], p[2]] as V3));
  // In Schulterhöhe zählt der Abstand der Schultergelenke, nicht der Umriss (dort hängen die Arme)
  const rumpfPunkte = (l: V3[], schulter: V3, bb: number) => {
    const innen = l.filter(p => p[1] < bb + 0.075 && (p[1] < schulter[1] - 0.15 || p[1] > bb + 0.045 || Math.abs(p[0]) < 0.6 * schulter[0]));
    for (let k = 0; k <= 12; k++) { const y = mix(schulter[1] - 0.05, bb, k / 12); innen.push([schulter[0], y, schulter[2]]); }
    return beideSeiten(innen);
  };
  const rumpf = new Abschnitt({ q: y => rahmenR(y), z: y => rahmenR(hoehe(y)), tQ: p => p[1], tZ: p => { const y = p[1], k = y < stufZ[1] ? 0 : 1; return stufQ[k] + (y - stufZ[k]) / (stufZ[k + 1] - stufZ[k]) * (stufQ[k + 1] - stufQ[k]); }, t0: q.huefte[1] + 0.04, t1: q.brustbein + 0.08 },
    rumpfPunkte(aus(['rumpf', 'hals', 'bein']).filter(p => p[1] > q.huefte[1] + 0.03), q.schulter, q.brustbein), rumpfPunkte(wahl((i, p) => zk.arm[i] < 0.25 && p[0] >= 0), z.schulter, z.brustbein + 0.012), 14);
  const bein = (a: V3, b: V3, c: V3, d: V3, t0: number, t1: number) => {
    const A = achse(a, b), B = achse(c, d), [a1, a2] = quer(A.u, [1, 0, 0]), [b1, b2] = quer(B.u, [1, 0, 0]);
    const nah = (X: ReturnType<typeof achse>, r: number) => (p: V3) => { const t = X.t(p); return t > t0 - 0.05 && t < t1 + 0.05 && laenge(sub(p, X.p(t))) < r && p[0] > 0.004; };
    return { t: A.t, s: new Abschnitt({ q: t => ({ o: A.p(t), e1: a1, e2: a2 }), z: t => ({ o: B.p(t), e1: b1, e2: b2 }), tQ: A.t, tZ: B.t, t0, t1 }, aus(['bein']).filter(nah(A, 0.14)), wahl((i, p) => zk.arm[i] < 0.3 && nah(B, 0.14)(p)), 150) };
  };
  const os = bein(q.huefte, q.knie, z.huefte, z.knie, 0.22, 0.98), us = bein(q.knie, q.knoechel, z.knie, z.knoechel, 0.02, 0.98);
  const arm = (a: V3, b: V3, c: V3, d: V3, w: [V3, V3], v: [V3, V3], t0: number, t1: number) => {
    const A = achse(a, b), B = achse(c, d);
    const r = (X: ReturnType<typeof achse>, w2: [V3, V3]) => (t: number): Rahmen => { const k = klemme(t), [e1, e2] = quer(X.u, norm([0, 1, 2].map(j => mix(w2[0][j], w2[1][j], k)) as V3)); return { o: X.p(t), e1, e2 }; };
    const nah = (X: ReturnType<typeof achse>) => (p: V3) => { const t = X.t(p); return t > t0 - 0.05 && t < t1 + 0.05 && laenge(sub(p, X.p(t))) < 0.09; };
    return { t: A.t, a: A, s: new Abschnitt({ q: r(A, w), z: r(B, v), tQ: A.t, tZ: B.t, t0, t1 }, aus(['arm']).filter(nah(A)), wahl((i, p) => zk.arm[i] > 0.7 && p[0] > 0 && nah(B)(p)), 150) };
  };
  const oa = arm(q.schulter, q.ellbogen, z.schulter, z.ellbogen, [q.ellAchse, q.ellAchse], [z.ellAchse, z.ellAchse], 0.45, 0.97), ua = arm(q.ellbogen, q.hand, z.ellbogen, z.hand, [q.ellAchse, q.handAchse], [z.ellAchse, z.handAchse], 0.04, 0.98);
  const misch = (a: V3, b: V3, w: number): V3 => (w <= 0 ? a : w >= 1 ? b : [mix(a[0], b[0], w), mix(a[1], b[1], w), mix(a[2], b[2], w)]);
  return (s, p) => {
    const g = s.teil.gruppe;
    if (g === 'bein') {
      const t = os.t(p), w = s.teil.name.includes('hip bone') ? 0 : glatt(-0.02, 0.25, t);
      if (t < 0.9) return misch(rumpf.bilde(p), os.s.bilde(p), w);
      return misch(os.s.bilde(p), us.s.bilde(p), glatt(-0.08, 0.08, us.t(p)));
    }
    if (g === 'arm' || g === 'schulter') {
      const t = oa.t(p), ab = laenge(sub(p, oa.a.p(klemme(t))));
      const w = g === 'arm' ? glatt(-0.08, 0.25, t) : glatt(-0.05, 0.3, t) * (1 - glatt(0.055, 0.1, ab));
      if (g === 'schulter' || t < 0.9) return misch(rumpf.bilde(p), oa.s.bilde(p), w);
      return misch(oa.s.bilde(p), ua.s.bilde(p), glatt(-0.08, 0.08, ua.t(p)));
    }
    return rumpf.bilde(p);
  };
}

// ---------- Latissimus (fehlt in BodyParts3D) ----------
// Als gespannte Fasern gebaut: jede Faser läuft vom Ursprung (Dornfortsätze Th7–L5, hinterer Beckenkamm) zum Ansatz vorn am
// Oberarm und legt sich dabei wie ein Gummiband um den Brustkorb. Die Fasern überkreuzen sich zum Ansatz hin: obere setzen
// unten an, untere oben. Daraus entstehen Fläche, Dicke, Faserrichtung und Sehnenplatte (Fascia thoracolumbalis).
export function baueLatissimus(ordner: string, stuecke: Stueck[], q: Marken): Stueck {
  const ns = 48, nt = 30;
  const dorn = WIRBEL.slice(6).map(n => punkte(ladeTeil(ordner, n)).filter(p => Math.abs(p[0]) < 0.012).reduce((a, b) => (b[2] < a[2] ? b : a)));
  const kreuz = punkte(ladeTeil(ordner, 'Sacrum')).filter(p => Math.abs(p[0]) < 0.012), kO = Math.max(...kreuz.map(p => p[1])), kU = Math.min(...kreuz.map(p => p[1]));
  for (const f of [0.3, 0.5]) { const y = mix(kO, kU, f); dorn.push(kreuz.filter(p => Math.abs(p[1] - y) < 0.006).reduce((a, b) => (b[2] < a[2] ? b : a))); }
  const becken = punkte(ladeTeil(ordner, 'Left hip bone')), zMin = Math.min(...becken.map(p => p[2])), zMax = Math.max(...becken.map(p => p[2]));
  const kamm: V3[] = [];
  for (let k = 0; k <= 8; k++) {
    const z = mix(zMin + 0.012, mix(zMin, zMax, 0.46), k / 8), nah = becken.filter(p => Math.abs(p[2] - z) < 0.006);
    kamm.push(nah.reduce((a, b) => (b[1] > a[1] ? b : a)));
  }
  const linie = (l: V3[], t: number): V3 => { const f = klemme(t) * (l.length - 1), k = Math.min(l.length - 2, Math.floor(f)), w = f - k; return [0, 1, 2].map(i => mix(l[k][i], l[k + 1][i], w)) as V3; };
  const tK = 0.6;
  const ursprung = (t: number): V3 => (t < tK ? add(linie(dorn, t / tK), [0.0005, 0, -0.0015]) : linie(kamm, (t - tK) / (1 - tK)));
  const u = norm(sub(q.ellbogen, q.schulter));
  const ansatz = (t: number): V3 => add(add(q.schulter, u, mix(0.085, 0.04, t)), norm([-0.25, 0, 1]), 0.013);

  // Hülle des Rumpfs ohne Trapez, Brust und Arm: größter Abstand von der Körpermitte je Winkel und Höhe
  const ohne = /trapezius|pectoralis|deltoid|rhomboid|supraspinatus|clavicle|vertebra|gluteus/;
  const teile = stuecke.filter(s => ['rumpf', 'schulter'].includes(s.teil.gruppe) && !ohne.test(s.teil.name)).concat(stuecke.filter(s => s.teil.name === 'Left hip bone'));
  const P: number[] = [], T: number[] = [];
  for (const s of teile) { const o = P.length / 3; P.push(...s.P); for (const t of s.T) T.push(t + o); }
  const baum = new Strahlbaum(P, T), zM = q.huefte[2] - 0.02, y0 = q.huefte[1], nY = 64, nW = 60, hY = 0.01;
  const R = new Float64Array(nY * (nW + 1));
  for (let i = 0; i < nY; i++) for (let k = 0; k <= nW; k++) {
    const w = Math.PI * k / nW, d: V3 = [Math.sin(w), 0, -Math.cos(w)], t = baum.strahl(add([0, y0 + i * hY, zM], d, 0.45), [-d[0], 0, -d[2]], 0.45);
    R[i * (nW + 1) + k] = t === Infinity ? 0 : 0.45 - t;
  }
  let H = R;
  for (let r = 0; r < 3; r++) {      // Rippenlücken überbrücken: glätten, aber nie unter die Hülle fallen
    const G = H.slice();
    for (let i = 0; i < nY; i++) for (let k = 0; k <= nW; k++) {
      let s = 0, w = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const ii = klemme(i + a, 0, nY - 1), kk = klemme(k + b, 0, nW), v = H[ii * (nW + 1) + kk]; if (v > 0) { const g = Math.exp(-(a * a + b * b) / 3); s += g * v; w += g; } }
      G[i * (nW + 1) + k] = Math.max(w ? s / w : 0, H[i * (nW + 1) + k] - 0.002);
    }
    H = G;
  }
  const radius = (w: number, y: number) => {
    const a = klemme((y - y0) / hY, 0, nY - 1.001), b = klemme(w / Math.PI * nW, 0, nW - 0.001), i = Math.floor(a), k = Math.floor(b), f = a - i, g = b - k, h = (ii: number, kk: number) => H[ii * (nW + 1) + kk];
    return mix(mix(h(i, k), h(i, k + 1), g), mix(h(i + 1, k), h(i + 1, k + 1), g), f);
  };
  // Fasern spannen
  let F: V3[][] = Array.from({ length: nt }, (_, j) => { const t = j / (nt - 1), a = ursprung(t), b = ansatz(t); return Array.from({ length: ns }, (_, i) => { const s = i / (ns - 1), p = [0, 1, 2].map(k => mix(a[k], b[k], s)) as V3; p[0] += 0.05 * Math.sin(Math.PI * s); p[2] -= 0.05 * Math.sin(Math.PI * s); return p; }); });
  for (let runde = 0; runde < 900; runde++) {
    const N = F.map(l => l.slice());
    for (let j = 0; j < nt; j++) for (let i = 1; i < ns - 1; i++) {
      const a = F[j][i - 1], b = F[j][i + 1], p = F[j][i], o = F[Math.max(0, j - 1)][i], v = F[Math.min(nt - 1, j + 1)][i];
      const neu = [0, 1, 2].map(k => mix((a[k] + b[k]) / 2, (o[k] + v[k]) / 2, j === 0 || j === nt - 1 ? 0 : 0.12)) as V3;
      for (let k = 0; k < 3; k++) neu[k] = mix(p[k], neu[k], 0.9);
      const dx = neu[0], dz = neu[2] - zM, r = Math.hypot(dx, dz), w = Math.atan2(Math.max(dx, 0), -dz), soll = radius(w, neu[1]) + 0.0015;
      if (neu[1] < q.schulter[1] - 0.05 && r < soll) { neu[0] = dx * soll / r; neu[2] = zM + dz * soll / r; }
      N[j][i] = neu;
    }
    F = N;
  }
  // Dicke und Sehnenplatte: der Muskelbauch beginnt oben fast an der Wirbelsäule, unten erst weit außen
  const saum = (t: number) => (t < 0.55 ? 0.03 + 0.43 * (t / 0.55) ** 1.8 : mix(0.46, 0.05, glatt(0.55, 1, t)));
  const NP: number[] = [], NT: number[] = [], phi: number[] = [], sehne: number[] = [];
  for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
    const p = F[j][i], s = i / (ns - 1), t = j / (nt - 1);
    const ds = sub(F[j][Math.min(ns - 1, i + 1)], F[j][Math.max(0, i - 1)]), dt = sub(F[Math.min(nt - 1, j + 1)][i], F[Math.max(0, j - 1)][i]);
    const n = norm(cross(ds, dt)), aussen = dot(n, [p[0], 0, p[2] - zM]) < 0 ? -1 : 1;
    const bauch = glatt(saum(t) - 0.03, saum(t) + 0.16, s), dick = 0.0012 + 0.0085 * bauch * (1 - 0.55 * glatt(0.8, 1, s)) * glatt(-0.02, 0.1, t) * (0.65 + 0.35 * glatt(0.2, 0.7, t));
    NP.push(...add(p, n, aussen * dick)); phi.push(s); sehne.push(Math.max(1 - glatt(saum(t) - 0.025, saum(t) + 0.025, s), glatt(0.93, 0.98, s)));
  }
  for (let j = 0; j < nt - 1; j++) for (let i = 0; i < ns - 1; i++) { const a = j * ns + i, b = a + 1, c = a + ns, d = c + 1; NT.push(a, b, c, b, d, c); }
  // Rand nach innen umschlagen, damit keine dünne Blattkante zu sehen ist
  const rand: number[] = []; for (let i = 0; i < ns; i++) rand.push(i); for (let j = 1; j < nt; j++) rand.push(j * ns + ns - 1); for (let i = ns - 2; i >= 0; i--) rand.push((nt - 1) * ns + i); for (let j = nt - 2; j > 0; j--) rand.push(j * ns);
  const erst = NP.length / 3;
  for (const r of rand) { const p = F[Math.floor(r / ns)][r % ns], d = norm([p[0], 0, p[2] - zM]); NP.push(...add(p, d, -0.004)); phi.push(phi[r]); sehne.push(sehne[r]); }
  for (let k = 0; k < rand.length; k++) { const l = (k + 1) % rand.length; NT.push(rand[k], erst + k, rand[l], rand[l], erst + k, erst + l); }
  // Umlaufsinn nach außen
  const nor = normalenVon(NP, NT); let aussen = 0; for (let i = 0; i < erst; i++) aussen += Math.sign(nor[3 * i] * NP[3 * i] + nor[3 * i + 2] * (NP[3 * i + 2] - zM));
  if (aussen < 0) for (let k = 0; k < NT.length; k += 3) { const a = NT[k + 1]; NT[k + 1] = NT[k + 2]; NT[k + 2] = a; }
  // Trapez liegt über dem Latissimus
  const lat = new Strahlbaum(NP, NT);
  for (const s of stuecke) if (/trapezius/.test(s.teil.name)) for (let i = 0; i < s.P.length; i += 3) {
    const p = punkt(s.P, i / 3), d = norm([p[0], 0, p[2] - zM]), r = Math.hypot(p[0], p[2] - zM), h = 0.4 - lat.strahl([d[0] * 0.4, p[1], zM + d[2] * 0.4], [-d[0], 0, -d[2]], 0.4);
    if (h > -1 && Number.isFinite(h) && r < h + 0.0025 && r > h - 0.02) { s.P[i] = d[0] * (h + 0.0025); s.P[i + 2] = zM + d[2] * (h + 0.0025); }
  }
  return { teil: { name: 'Latissimus dorsi', einheit: 'lat', art: 'm', gruppe: 'rumpf', ziel: 3000 }, P: Float64Array.from(NP), T: Uint32Array.from(NT), phi: Float64Array.from(phi), sehne: Float64Array.from(sehne) };
}

// ---------- Feine Einpassung an die Körperoberfläche ----------
// Abstand Haut → Muskelhülle messen, stark glätten und die Muskeln um diesen Betrag verschieben. Das Relief einzelner Muskeln
// ist kleiner als die Glättung und bleibt deshalb erhalten.
export function feineEinpassung(stuecke: Stueck[], zk: Ziel, g: 'm' | 'w') {
  const n = zk.P.length / 3, V = (i: number) => punkt(zk.P, i), N = (i: number) => punkt(zk.N, i), z = zk.marken;
  const nb = nachbarn({ P: Float64Array.from(zk.P), T: Uint32Array.from(zk.T) }), eigene = new Strahlbaum(zk.P, zk.T);
  const links = Array.from({ length: n }, (_, i) => i).filter(i => zk.P[3 * i] > -0.03);
  const gitterArm = new Punktgitter(zk.P, links.filter(i => zk.arm[i] > 0.5 && zk.P[3 * i] > 0)), gitterRest = new Punktgitter(zk.P, links.filter(i => zk.arm[i] <= 0.6)), gitterAlle = new Punktgitter(zk.P, links);
  const ellHand = achse(z.ellbogen, z.hand);
  const messbar = links.filter(i => { const p = V(i); return p[1] < z.schaedel - 0.07 && p[1] > z.knoechel[1] + 0.03 && !(zk.arm[i] > 0.7 && ellHand.t(p) > 0.93); });
  for (const lambda of [45, 20, 10]) {
    const baum = (f: (s: Stueck) => boolean) => { const P: number[] = [], T: number[] = []; for (const s of stuecke) if (f(s)) { const o = P.length / 3; for (const x of s.P) P.push(x); for (const t of s.T) T.push(t + o); const m = P.length / 3; for (let i = 0; i < s.P.length; i += 3) P.push(-s.P[i], s.P[i + 1], s.P[i + 2]); for (const t of s.T) T.push(t + m); } return new Strahlbaum(P, T); };
    const bArm = baum(s => ['arm', 'schulter'].includes(s.teil.gruppe)), bRest = baum(s => s.teil.gruppe !== 'arm');
    const d = new Float64Array(n), w = new Float64Array(n);
    let summe = 0, zahl = 0;
    for (const i of messbar) {
      const p = V(i), nn = N(i), frei = eigene.strahl(add(p, nn, 0.001), nn, 0.1), start = Math.min(0.045, frei === Infinity ? 0.045 : 0.45 * frei);
      const t = (zk.arm[i] > 0.5 ? bArm : bRest).strahl(add(p, nn, start), [-nn[0], -nn[1], -nn[2]], start + 0.05);
      if (t === Infinity) continue;
      const u = t - start - 0.0015;
      const brust = g === 'w' && nn[2] > 0.1 && Math.abs(p[0]) < 0.17 && p[1] < z.brustbein - 0.04 && p[1] > z.brustbein - 0.27;
      if (brust && u > 0.008) { d[i] = 0.008; w[i] = 0.3; continue; }      // Brustdrüse und Fett gehören nicht zum Muskel
      d[i] = u; w[i] = 1; summe += Math.abs(u); zahl++;
    }
    let u = d.slice();
    for (let r = 0; r < 300; r++) { const v = u.slice(); for (const i of links) { let s = 0; for (const j of nb[i]) s += u[j]; v[i] = (w[i] * d[i] + lambda * s / nb[i].length) / (w[i] + lambda); } u = v; }
    for (const s of stuecke) {
      const gitter = s.teil.gruppe === 'arm' ? gitterArm : s.teil.gruppe === 'schulter' ? gitterAlle : gitterRest;
      for (let i = 0; i < s.P.length / 3; i++) {
        const p = punkt(s.P, i), nah = gitter.naechste(p, 5); if (!nah.length) continue;
        let gw = 0; const v: V3 = [0, 0, 0];
        for (const { i: j, d: ab } of nah) { const k = 1 / (ab * ab + 1e-4); gw += k; for (let a = 0; a < 3; a++) v[a] -= k * u[j] * -zk.N[3 * j + a]; }
        const tief = 1 - 0.75 * glatt(0.03, 0.09, nah[0].d);
        for (let a = 0; a < 3; a++) s.P[3 * i + a] += tief * v[a] / gw;
      }
    }
    console.log(g, 'Einpassung λ', lambda, 'mittlerer Abstand', (1000 * summe / zahl).toFixed(1), 'mm bei', zahl, 'Punkten');
  }
}

// ---------- Laden und vereinfachen ----------
// Höhen der Schaltsehnen des geraden Bauchmuskels und halbe Breite des Muskels (Linea semilunaris), im Relief der Quelle gemessen
const SCHALTSEHNEN = [0.967, 1.026, 1.09];
const HALBBREITE: [number, number][] = [[0.79, 0.017], [0.85, 0.036], [0.9, 0.054], [0.96, 0.068], [1.03, 0.073], [1.3, 0.076]];
const tabelle = (l: [number, number][], x: number) => { for (let k = 1; k < l.length; k++) if (x <= l[k][0]) return mix(l[k - 1][1], l[k][1], klemme((x - l[k - 1][0]) / (l[k][0] - l[k - 1][0]))); return l[l.length - 1][1]; };

// BodyParts3D zeichnet den äußeren schrägen Bauchmuskel samt Aponeurose bis zur Mitte; der gerade Bauchmuskel drückt sich
// darunter durch. Wie auf Muskeltafeln üblich nehmen wir die Aponeurose vorn ab: die Fläche wird an der Linea semilunaris
// geschnitten, der mittlere Teil geglättet (keine schrägen Stränge) und zwischen den Schaltsehnen leicht gewölbt.
function baueBauch(roh: Netz, teil: Teil): Stueck[] {
  const w = new Float64Array(roh.P.length / 3);
  for (let i = 0; i < w.length; i++) { const [x, y, z] = punkt(roh.P, i); w[i] = z < 0.13 ? 0.05 : x - tabelle(HALBBREITE, y); }
  const [mitte, seite] = zerschneide(roh, w);
  const recht: Stueck = { teil: { ...teil, name: 'Rectus abdominis', einheit: 'bauch_g', ziel: 2600 }, ...vereinfache(mitte, 5200, 0.003, true) };
  const fest = randPunkte(recht);
  glaette(recht, 14, i => (fest[i] ? 0 : 1));
  const N = normalenVon(recht.P, recht.T), sehne = new Float64Array(recht.P.length / 3), lage = sehne.slice();
  for (let i = 0; i < sehne.length; i++) {
    const [x, y] = punkt(recht.P, i), hw = tabelle(HALBBREITE, y), q = klemme(x / hw);
    const bogen = 0.008 * Math.sin(Math.PI * q) - 0.006 * q;                         // Schaltsehnen verlaufen als flacher Bogen
    let nah = Infinity; for (const s of SCHALTSEHNEN) nah = Math.min(nah, Math.abs(y - s - bogen));
    const bauch = glatt(0, 0.022, nah) * glatt(0, 0.3, 1 - q) * glatt(0.0, 0.18, q);
    const h = N[3 * i + 2] > 0.2 ? 0.0042 * bauch - 0.0012 * (1 - glatt(0, 0.006, nah)) - 0.001 : 0;
    for (let k = 0; k < 3; k++) recht.P[3 * i + k] += h * N[3 * i + k];
    sehne[i] = Math.max(1 - glatt(0.001, 0.0065, nah), 1 - glatt(0.0, 0.05, 1 - q)); lage[i] = y;
  }
  recht.sehne = sehne; recht.phi = lage;
  const schraeg: Stueck = { teil: { ...teil }, ...vereinfache(seite, 7000, 0.003, true) };
  const S = new Float64Array(schraeg.P.length / 3);
  // Sehnenplatte wie auf den Tafeln (Gray 392): Muskelkante zwei Finger neben dem geraden Bauchmuskel, auf Höhe des vorderen
  // Darmbeinstachels knickt sie nach außen ab – darunter ist alles Sehnenplatte bis zum Leistenband
  for (let i = 0; i < S.length; i++) { const [x, y, z] = punkt(schraeg.P, i), d = z < 0.1 ? 1 : x - tabelle(HALBBREITE, y); S[i] = Math.max(1 - glatt(0.004, 0.02, d - 0.012 * glatt(0.98, 0.92, y)), 1 - glatt(0.888, 0.915, y + 0.12 * Math.max(0, x - 0.09))); }
  schraeg.sehne = S;
  return [recht, schraeg];
}

export async function ladeAlles(ordner: string): Promise<Stueck[]> {
  await bereit();
  return TEILE.flatMap(teil => {
    const roh = ladeTeil(ordner, teil.name);
    if (teil.name === 'Left external oblique') return baueBauch(roh, teil);
    if (teil.name === 'Left iliotibial tract') return [{ teil, ...vereinfache(schneideTractus(roh, ordner), teil.ziel, 0.003, true) }];
    return [{ teil, ...vereinfache(roh, teil.ziel, 0.004) }];
  });
}

// In der Quelle umhüllt der Tractus die halbe Hüfte. Auf den Tafeln ist er ein Band außen am Oberschenkel: oben etwa 5 cm breit,
// am Schienbeinkopf 2,5 cm; darüber liegen Schenkelbindenspanner und mittlerer Gesäßmuskel frei
function schneideTractus(n: Netz, ordner: string): Netz {
  const femur = punkte(ladeTeil(ordner, 'Left femur')), oben = Math.max(...femur.map(p => p[1])), p = punkte(n), unten = Math.min(...p.map(q => q[1]));
  const rh = femur.filter(q => q[1] > oben - 0.09).reduce((a, b) => (b[0] > a[0] ? b : a)), fuss = p.filter(q => q[1] < unten + 0.012), zU = fuss.reduce((a, q) => a + q[2], 0) / fuss.length;
  const wert = p.map(q => { const t = klemme((rh[1] - q[1]) / (rh[1] - unten)), zz = mix(rh[2] + 0.004, zU, t), breit = mix(0.019, 0.011, glatt(0.1, 0.95, t)); return Math.max(Math.abs(q[2] - zz) - breit * (1 - glatt(rh[1] - 0.02, rh[1] + 0.05, q[1])), q[1] - rh[1] - 0.05); });
  return zerschneide(n, wert)[0];
}

// Schichtung nach der Einpassung: Was anatomisch darunter liegt, darf nicht durch die Deckschicht stoßen
function ordneSchichten(st: Stueck[], zk: Ziel) {
  const unter = (oben: RegExp, unten: RegExp, abstand: number, weit = 0.03) => {
    const P: number[] = [], T: number[] = []; for (const s of st) if (oben.test(s.teil.name)) { const o = P.length / 3; P.push(...s.P); for (const t of s.T) T.push(t + o); }
    const b = new Strahlbaum(P, T), g = new Punktgitter(zk.P, Array.from({ length: zk.P.length / 3 }, (_, i) => i).filter(i => zk.P[3 * i] > -0.03 && zk.arm[i] <= 0.6)); let zahl = 0;
    for (const s of st) if (unten.test(s.teil.name)) {
      const V = new Float64Array(s.P.length / 3), R: V3[] = [];
      for (let i = 0; i < V.length; i++) { const p = punkt(s.P, i), [q] = g.naechste(p, 1), n = q ? punkt(zk.N, q.i) : [0, 0, 1] as V3; R.push(n); const d = b.strahl(add(p, n, weit), [-n[0], -n[1], -n[2]], 2 * weit); if (d !== Infinity && weit - d < abstand) V[i] = abstand - weit + d; }
      const nb = nachbarn(s); let W = V; for (let r = 0; r < 3; r++) W = W.map((v, i) => { let m = 0; for (const j of nb[i]) m += W[j]; return Math.max(V[i], nb[i].length ? m / nb[i].length : v); });
      for (let i = 0; i < V.length; i++) if (W[i] > 0) { zahl++; for (let k = 0; k < 3; k++) s.P[3 * i + k] -= W[i] * R[i][k]; }
    }
    console.log('Schicht', oben.source, 'über', unten.source.slice(0, 40), zahl, 'Punkte');
  };
  unter(/Latissimus/, /iliocostalis|longissimus|spinalis|serratus posterior|rib$|rhomboid|vertebra/, 0.002);
  unter(/trapezius/, /iliocostalis|longissimus|spinalis|rhomboid|splenius|semispinalis|levator|supraspinatus|Latissimus/, 0.0015, 0.02);
  unter(/tensor fasciae|gluteus medius/, /iliotibial|gluteus minimus/, 0.001, 0.02);
}

// Kniekappe: Quadrizepssehne, Kniescheibenband und seitliche Haltebänder als eine Hülle über Knochen und Muskelspitzen
export function baueKnie(stuecke: Stueck[]): Stueck[] {
  const L = (n: string) => punkte(stuecke.find(s => s.teil.name === n)!), pat = L('Left patella'), tib = L('Left tibia');
  const pm = mitteVon(pat), py = pat.map(q => q[1]), oben = Math.max(...py), unten = Math.min(...py), ty = Math.max(...tib.map(q => q[1]));
  const kopf = tib.filter(q => q[1] > ty - 0.02), mx = kopf.reduce((a, q) => a + q[0], 0) / kopf.length, mz = kopf.reduce((a, q) => a + q[2], 0) / kopf.length;
  const huelle = (f: RegExp) => { const P: number[] = [], T: number[] = []; for (const s of stuecke) if (f.test(s.teil.name)) { const o = P.length / 3; P.push(...s.P); for (const t of s.T) T.push(t + o); } return new Strahlbaum(P, T); };
  const kn = huelle(/femur$|tibia$|patella$|fibula$/), mu = huelle(/rectus femoris|vastus/), nY = 44, nW = 56, y1 = oben + 0.06, y0 = ty - 0.062, wM = 1.75;
  let R = new Float64Array(nY * nW), min: Float64Array;
  for (let i = 0; i < nY; i++) for (let k = 0; k < nW; k++) {
    const y = mix(y1, y0, i / (nY - 1)), w = mix(-wM, wM, k / (nW - 1)), d: V3 = [Math.sin(w), 0, Math.cos(w)], o: V3 = [mx + 0.2 * d[0], y, mz + 0.2 * d[2]], g: V3 = [-d[0], 0, -d[2]];
    const a = kn.strahl(o, g, 0.2), b = mu.strahl(o, g, 0.2), ra = a === Infinity ? 0 : 0.2 - a + 0.0016, rb = b === Infinity ? 0 : 0.2 - b - 0.0035;
    const x = mx + ra * d[0]; // Relief: Kniescheibenband
    const band = y < unten + 0.01 ? 0.0035 * Math.exp(-(((x - mix(pm[0], pm[0] + 0.002, 0.5)) / 0.012) ** 4)) : 0;
    R[i * nW + k] = Math.max(ra + band, rb);
  }
  min = R.slice();
  for (let r = 0; r < 18; r++) { const G = R.slice(); for (let i = 0; i < nY; i++) for (let k = 0; k < nW; k++) { let s = 0, w = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const ii = klemme(i + a, 0, nY - 1), kk = klemme(k + b, 0, nW - 1); s += R[ii * nW + kk]; w++; } G[i * nW + k] = Math.max(s / w, min[i * nW + k] - (r < 6 ? 0.0004 : 0.002)); } R = G; }
  const P: number[] = [], T: number[] = [], phi: number[] = [];
  for (let i = 0; i < nY; i++) for (let k = 0; k < nW; k++) {
    const y = mix(y1, y0, i / (nY - 1)), w = mix(-wM, wM, k / (nW - 1)), rand = Math.min(i / 3, (nY - 1 - i) / 4, k / 3, (nW - 1 - k) / 3, 1), q = R[i * nW + k] - 0.006 * (1 - rand) ** 2;
    P.push(mx + q * Math.sin(w), y, mz + q * Math.cos(w)); phi.push(i / (nY - 1));
    if (i < nY - 1 && k < nW - 1) { const a = i * nW + k, b = a + 1, c = a + nW, d = c + 1; T.push(a, c, b, b, c, d); }
  }
  return [{ teil: { name: 'Kniekappe', einheit: '', art: 's', gruppe: 'bein', ziel: 4000 }, P: Float64Array.from(P), T: Uint32Array.from(T), phi: Float64Array.from(phi) }];
}

// ---------- Fertigstellen: verdecktes Innere weglassen, Fasern, Sehnen, Verschattung, Kopplung ----------
export interface Ausgabe { P: number[]; T: number[]; nr: number[]; gew: number[]; einheit: number[]; gewebe: number[]; sehne: number[]; ao: number[]; bauch: number[]; phase: number[]; phi: number[]; tief: Float32Array; ohneSpiegel: { v: number; t: number } }

// Unterlage: der Körper, außerhalb der Hautzonen nach innen gezogen (schließt die Spalten zwischen den Muskeln)
export function unterlage(zk: Ziel, st: Stueck[]): Float32Array {
  const n = zk.P.length / 3, b = new Strahlbaum(zk.P, zk.T), nb = nachbarn({ P: Float64Array.from(zk.P), T: Uint32Array.from(zk.T) });
  let tief = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = punkt(zk.P, i), nn = punkt(zk.N, i), d = b.strahl(add(p, nn, -0.002), [-nn[0], -nn[1], -nn[2]], 0.2); tief[i] = Math.min(0.034, 0.36 * (d === Infinity ? 0.1 : d)); }
  for (let r = 0; r < 6; r++) { const u = tief.slice(); nb.forEach((l, i) => { let s = tief[i]; for (const j of l) s += tief[j]; u[i] = s / (l.length + 1); }); tief = u; }
  // überall unter der obersten Muskelschicht (bei der Frau liegt über dem Brustmuskel mehr Gewebe)
  const P: number[] = [], T: number[] = [];
  for (const s of st) if (s.teil.art === 'm') for (const sp of [1, -1]) { const o = P.length / 3; for (let i = 0; i < s.P.length; i += 3) P.push(sp * s.P[i], s.P[i + 1], s.P[i + 2]); for (const t of s.T) T.push(t + o); }
  const m = new Strahlbaum(P, T); let mind = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = punkt(zk.P, i), nn = punkt(zk.N, i), d = m.strahl(add(p, nn, 0.01), [-nn[0], -nn[1], -nn[2]], 0.055); if (d !== Infinity) mind[i] = d - 0.01 + 0.007; }
  for (let r = 0; r < 2; r++) { const u = mind.slice(); nb.forEach((l, i) => { for (const j of l) u[i] = Math.max(u[i], 0.85 * mind[j]); }); mind = u; }
  for (let i = 0; i < n; i++) tief[i] = Math.min(0.039, Math.max(tief[i], mind[i]));
  return tief;
}

function harmonisch(n: Netz, fest: Map<number, number>, start: Float64Array): Float64Array {
  const nb = nachbarn(n), u = start.slice(); for (const [i, w] of fest) u[i] = w;
  const g = nb.map((l, i) => l.map(j => 1 / (laenge(sub(punkt(n.P, i), punkt(n.P, j))) + 1e-5)));
  for (let r = 0; r < 350; r++) nb.forEach((l, i) => { if (fest.has(i) || !l.length) return; let s = 0, w = 0; l.forEach((j, k) => { s += g[i][k] * u[j]; w += g[i][k]; }); u[i] += 1.75 * (s / w - u[i]); });
  return u;
}
function gradient(n: Netz, u: ArrayLike<number>): V3[] {
  const G: V3[] = Array.from({ length: n.P.length / 3 }, () => [0, 0, 0]);
  for (let t = 0; t < n.T.length; t += 3) {
    const e = [n.T[t], n.T[t + 1], n.T[t + 2]], [a, b, c] = e.map(i => punkt(n.P, i)), nn = cross(sub(b, a), sub(c, a)), f2 = dot(nn, nn); if (f2 < 1e-20) continue;
    const g = add(add([0, 0, 0], cross(nn, sub(a, c)), (u[e[1]] - u[e[0]]) / f2), cross(nn, sub(b, a)), (u[e[2]] - u[e[0]]) / f2), fl = Math.sqrt(f2);
    for (const i of e) for (let k = 0; k < 3; k++) G[i][k] += fl * g[k];
  }
  return G;
}
// Faserrichtung je Punkt und Lage entlang der Faser (0 = Ursprung, 1 = Ansatz)
function fasern(s: Stueck, alle: Stueck[]): { f: V3[]; phi: Float64Array } {
  const n = s.P.length / 3, N = normalenVon(s.P, s.T), nb = nachbarn(s);
  // Hauptachse
  const m: V3 = [0, 0, 0]; for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) m[k] += s.P[3 * i + k] / n;
  let ax: V3 = [0.1, 1, 0.1]; for (let r = 0; r < 40; r++) { const q: V3 = [0, 0, 0]; for (let i = 0; i < n; i++) { const d = sub(punkt(s.P, i), m), w = dot(d, ax); for (let k = 0; k < 3; k++) q[k] += w * d[k]; } ax = norm(q); }
  if (ax[1] > 0) ax = [-ax[0], -ax[1], -ax[2]];        // von oben nach unten
  const h = new Float64Array(n); let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { h[i] = dot(sub(punkt(s.P, i), m), ax); lo = Math.min(lo, h[i]); hi = Math.max(hi, h[i]); }
  for (let i = 0; i < n; i++) h[i] = (h[i] - lo) / (hi - lo);
  let phi: Float64Array = h, richtung: V3[];
  if (s.teil.einheit === 'bauch_s') {
    // außen hinten steil, vorn schräg nach innen unten – senkrecht zu den Strängen des inneren schrägen Bauchmuskels
    richtung = Array.from({ length: n }, (_, i) => { const nn = punkt(N, i), e = norm(cross([0, 1, 0], nn)), vorn = nn[0] > 0 ? (e[2] > 0 ? e : [-e[0], -e[1], -e[2]] as V3) : e, k = mix(1.25, 0.62, glatt(-0.3, 0.8, nn[2])); const inn: V3 = nn[2] > 0.3 && vorn[0] > 0 ? [-vorn[0], -vorn[1], -vorn[2]] : vorn; return add([inn[0] * Math.cos(k), inn[1] * Math.cos(k), inn[2] * Math.cos(k)], [0, -1, 0], Math.sin(k)); });
  } else if (s.phi) { phi = s.phi; richtung = gradient(s, phi); }
  else {
    const fest = new Map<number, number>();
    if (s.teil.ursprung && s.teil.ansatz) {
      const nah = (nn: string[]) => { const p: number[] = []; for (const x of alle) if (nn.includes(x.teil.name)) for (const q of x.P) p.push(q); const g = new Punktgitter(p, Array.from({ length: p.length / 3 }, (_, i) => i)); return Array.from({ length: n }, (_, i) => g.naechste(punkt(s.P, i), 1)[0]?.d ?? 1); };
      const u = nah(s.teil.ursprung), a = nah(s.teil.ansatz), grenze = (d: number[]) => Math.max(0.006, d.slice().sort((x, y) => x - y)[Math.floor(0.04 * n)]);
      const gu = grenze(u), ga = Math.min(0.012, grenze(a));
      for (let i = 0; i < n; i++) if (a[i] <= ga && a[i] <= u[i]) fest.set(i, 1); else if (u[i] <= gu) fest.set(i, 0);
    } else for (let i = 0; i < n; i++) if (h[i] < 0.04) fest.set(i, 0); else if (h[i] > 0.96) fest.set(i, 1);
    const u = harmonisch(s, fest, h); richtung = gradient(s, u);
    if (s.teil.ursprung) phi = u;
  }
  let f = richtung.map((g, i) => { const nn = punkt(N, i), t = add(g, nn, -dot(g, nn)); return laenge(t) > 1e-9 ? norm(t) : norm(add(ax, nn, -dot(ax, nn))); });
  for (let r = 0; r < 4; r++) f = f.map((g, i) => { let q = g; for (const j of nb[i]) q = add(q, f[j], 1 / nb[i].length); const nn = punkt(N, i); return norm(add(q, nn, -dot(q, nn))); });
  // Fächer: Die Lösung u ist harmonisch, also ist N × ∇u wirbelfrei und die Querlage exakt integrierbar – wenn die Faserdichte
  // mit |∇u| zunimmt. Genau so laufen Fasern zum Ansatz hin enger zusammen; mit fester Dichte entstünden Wellen.
  if (s.teil.ursprung && s.teil.ansatz && !s.phi) {
    // Gradient je Punkt ist flächengewichtet aufsummiert → durch die Fläche teilen
    const fla = new Float64Array(n); for (let t = 0; t < s.T.length; t += 3) { const [a, b, c] = [0, 1, 2].map(k => punkt(s.P, s.T[t + k])), f2 = laenge(cross(sub(b, a), sub(c, a))); for (let k = 0; k < 3; k++) fla[s.T[t + k]] += f2; }
    const g = richtung.map((x, i) => { const nn = punkt(N, i); return laenge(add(x, nn, -dot(x, nn))) / (fla[i] || 1); });
    const med = g.filter(x => x > 0).sort((x, y) => x - y)[Math.floor(0.5 * n)] || 1;
    f = f.map((v, i) => { const k = klemme(g[i] / med, 0.3, 3.5); return [v[0] * k, v[1] * k, v[2] * k]; });
  }
  return { f, phi };
}
// Querlage zur Faser in Metern: kleinste Quadrate über alle Kanten (konjugierte Gradienten)
function querlage(n: Netz, f: V3[]): Float64Array {
  const N = normalenVon(n.P, n.T), nb = nachbarn(n), m = nb.length, q = f.map((g, i) => cross(punkt(N, i), g)), b = new Float64Array(m);
  nb.forEach((l, i) => { for (const j of l) b[i] -= dot(add(q[i], q[j]), sub(punkt(n.P, j), punkt(n.P, i))) / 2; });
  const A = (x: Float64Array) => { const y = new Float64Array(m); nb.forEach((l, i) => { for (const j of l) y[i] += x[i] - x[j]; y[i] += 1e-7 * x[i]; }); return y; };
  const x = new Float64Array(m), r = b.slice(), p = r.slice(); let rr = r.reduce((a, v) => a + v * v, 0); const r0 = rr;
  for (let k = 0; k < 600 && rr > 1e-10 * r0; k++) { const Ap = A(p); let pa = 0; for (let i = 0; i < m; i++) pa += p[i] * Ap[i]; const al = rr / pa; let rn = 0; for (let i = 0; i < m; i++) { x[i] += al * p[i]; r[i] -= al * Ap[i]; rn += r[i] * r[i]; } const be = rn / rr; for (let i = 0; i < m; i++) p[i] = r[i] + be * p[i]; rr = rn; }
  return x;
}

// Kleine freistehende Reste (Fläche unter der Schwelle) entfernen
function ohneInseln(P: ArrayLike<number>, T: number[], min: number) {
  const v = new Map<number, number>(), wurzel = (i: number): number => { let r = i; while (v.get(r) !== undefined && v.get(r) !== r) r = v.get(r)!; v.set(i, r); return r; };
  for (let t = 0; t < T.length; t += 3) { const a = wurzel(T[t]), b = wurzel(T[t + 1]), c = wurzel(T[t + 2]); v.set(b, a); v.set(wurzel(c), a); }
  const f = new Map<number, number>(), fl = (t: number) => laenge(cross(sub(punkt(P, T[t + 1]), punkt(P, T[t])), sub(punkt(P, T[t + 2]), punkt(P, T[t])))) / 2;
  for (let t = 0; t < T.length; t += 3) { const w = wurzel(T[t]); f.set(w, (f.get(w) ?? 0) + fl(t)); }
  let o = 0; for (let t = 0; t < T.length; t += 3) if (f.get(wurzel(T[t]))! >= min) { T[o] = T[t]; T[o + 1] = T[t + 1]; T[o + 2] = T[t + 2]; o += 3; }
  T.length = o;
}

export function fertigstellen(alle: Stueck[], zk: Ziel): Ausgabe {
  const zone = hautZone(zk.daten), n = zk.P.length / 3, tiefVoll = unterlage(zk, alle), tief = tiefVoll.map((t, i) => t * (1 - zone[i]));
  const links = Array.from({ length: n }, (_, i) => i).filter(i => zk.P[3 * i] > -0.03);
  const gA = new Punktgitter(zk.P, links.filter(i => zk.arm[i] > 0.5 && zk.P[3 * i] > 0)), gR = new Punktgitter(zk.P, links.filter(i => zk.arm[i] <= 0.6)), gX = new Punktgitter(zk.P, links);
  const gitter = (s: Stueck) => (s.teil.gruppe === 'arm' ? gA : s.teil.gruppe === 'schulter' ? gX : gR);
  // Bäume für Sichtbarkeit und Verschattung: alle Muskeln beidseits, Haut der Hautzonen, Unterlage
  const P: number[] = [], T: number[] = [];
  const dazu = (Q: ArrayLike<number>, D: ArrayLike<number>, sp: boolean) => { const o = P.length / 3; for (let i = 0; i < Q.length; i += 3) P.push(sp ? -Q[i] : Q[i], Q[i + 1], Q[i + 2]); for (let i = 0; i < D.length; i++) T.push(D[i] + o); };
  // Stücke in den Hautzonen (Finger-, Zehensehnen, Schädelansätze) abschneiden
  const zoneBei = (s: Stueck, p: V3) => { let a = 0, w = 0; for (const { i, d } of gitter(s).naechste(p, 3)) { const k = 1 / (d + 1e-3); a += k * zone[i]; w += k; } return w ? a / w : 0; };
  const stuecke = alle.map(s => {
    const Z = Array.from({ length: s.P.length / 3 }, (_, i) => zoneBei(s, punkt(s.P, i))), nt: number[] = [];
    for (let t = 0; t < s.T.length; t += 3) if (Z[s.T[t]] < 0.8 || Z[s.T[t + 1]] < 0.8 || Z[s.T[t + 2]] < 0.8) nt.push(s.T[t], s.T[t + 1], s.T[t + 2]);
    // … und davor unter die Haut abtauchen lassen, damit keine ausgefransten Enden stehen bleiben
    const Q = s.P.slice(); Z.forEach((zz, i) => { const t = 0.009 * glatt(0.12, 0.7, zz); if (!t) return; const [q] = gitter(s).naechste(punkt(s.P, i), 1); for (let k = 0; k < 3; k++) Q[3 * i + k] -= t * zk.N[3 * q.i + k]; });
    return { ...s, P: Q, T: Uint32Array.from(nt) };
  });
  for (const s of stuecke) { dazu(s.P, s.T, false); if (!s.teil.mitte) dazu(s.P, s.T, true); }
  const innen = new Float64Array(zk.P.length); for (let i = 0; i < innen.length; i++) innen[i] = zk.P[i] - tief[Math.floor(i / 3)] * zk.N[i];
  dazu(innen, zk.T, false);
  // Zusätzliche Wachstumszustände: Was erst beim Untrainierten oder beim sehr Muskulösen zum Vorschein kommt, muss erhalten bleiben
  const koppel = (s: Stueck, p: V3) => { const nah = gitter(s).naechste(p, 4), w = nah.map(x => 1 / (x.d * x.d + 4e-5)), sw = w.reduce((x, y) => x + y, 0); return nah.map((x, k) => ({ i: x.i, w: w[k] / sw })); };
  const dicke = stuecke.map(s => {
    const N = normalenVon(s.P, s.T), e = new Strahlbaum(s.P, s.T), nb = nachbarn(s);
    let d = Float64Array.from({ length: s.P.length / 3 }, (_, i) => { const nn = punkt(N, i), t = e.strahl(add(punkt(s.P, i), nn, -0.0004), [-nn[0], -nn[1], -nn[2]], 0.06); return t === Infinity ? 0.004 : Math.min(t, 0.04); });
    for (let r = 0; r < 5; r++) d = d.map((x, i) => { let q = x; for (const j of nb[i]) q += d[j]; return q / (nb[i].length + 1); });
    if (s.teil.name.includes('tract')) d.fill(0.024);      // das Band liegt auf dem äußeren Oberschenkelmuskel und wird mit ihm nach außen gedrückt
    return { N, d };
  });
  const vf = new Verformer(zk.daten.koerper); vf.setzePose(zk.daten.haut, zk.matrizen);
  const zustaende = (process.env.ENTWURF ? [] : [0.3, 1.5]).map(mu => {
    vf.verforme(() => mu, BINDUNG.omega);
    const K = vf.pos.slice(), Q: number[] = [], D: number[] = [], lagen: Float64Array[] = [], faktor = (mu > BINDUNG.mu ? DICKE_SOLL : DICKENSCHWUND) * (mu - BINDUNG.mu);
    stuecke.forEach((s, q) => {
      const L = Float64Array.from(s.P), { N, d } = dicke[q];
      for (let i = 0; i < d.length; i++) { for (const { i: j, w } of koppel(s, punkt(s.P, i))) for (let k = 0; k < 3; k++) L[3 * i + k] += w * (K[3 * j + k] - zk.P[3 * j + k]); if (s.teil.einheit) for (let k = 0; k < 3; k++) L[3 * i + k] += faktor * d[i] * N[3 * i + k]; }
      lagen.push(L);
      for (const sp of s.teil.mitte ? [1] : [1, -1]) { const o = Q.length / 3; for (let i = 0; i < L.length; i += 3) Q.push(sp * L[i], L[i + 1], L[i + 2]); for (const t of s.T) D.push(t + o); }
    });
    const o = Q.length / 3; for (let i = 0; i < K.length; i++) Q.push(K[i] - tief[Math.floor(i / 3)] * vf.nor[i]); for (let i = 0; i < zk.T.length; i++) D.push(zk.T[i] + o);
    return { baum: new Strahlbaum(Q, D), lagen };
  });
  const baum = new Strahlbaum(P, T), H24 = halbkugel(28), H96 = halbkugel(process.env.ENTWURF ? 36 : 110);
  const aus: Ausgabe = { P: [], T: [], nr: [], gew: [], einheit: [], gewebe: [], sehne: [], ao: [], bauch: [], phase: [], phi: [], tief: tiefVoll, ohneSpiegel: { v: 0, t: 0 } };
  const l4 = mitteVon(punkte(alle.find(s => s.teil.name === 'Fourth lumbar vertebra')!))[1];
  const c7 = mitteVon(punkte(alle.find(s => s.teil.name === 'Seventh cervical vertebra')!));
  const trapez = stuecke.filter(x => x.teil.name.includes('trapezius')).map(x => ({ n: x.teil.name, g: new Punktgitter(x.P, Array.from({ length: x.P.length / 3 }, (_, i) => i)) }));
  // erst alles, was gespiegelt wird, dann die Stücke in der Körpermitte
  for (const s of [...stuecke.filter(x => !x.teil.mitte), ...stuecke.filter(x => x.teil.mitte)]) {
    if (!s.T.length) continue;
    const N = normalenVon(s.P, s.T), m = s.P.length / 3, sicht = new Uint8Array(m), nrS = stuecke.indexOf(s);
    for (let i = 0; i < m; i++) {
      const nn = punkt(N, i), [t, b] = basis(nn);
      if ((gitter(s).naechste(punkt(s.P, i), 1)[0]?.d ?? 1) > 0.075) continue;      // tief im Körper: nie sichtbar
      for (const [bm, L] of [[baum, s.P], ...zustaende.map(z => [z.baum, z.lagen[nrS]])] as [Strahlbaum, Float64Array][]) {
        const o = add(punkt(L, i), nn, 0.0008);
        for (const h of H24) if (bm.strahl(o, add(add([nn[0] * h[2], nn[1] * h[2], nn[2] * h[2]], t, h[0]), b, h[1]), 0.6, 1e-5, true) === Infinity) { sicht[i] = 1; break; }
        if (sicht[i]) break;
      }
    }
    const nT: number[] = []; for (let t = 0; t < s.T.length; t += 3) if (sicht[s.T[t]] || sicht[s.T[t + 1]] || sicht[s.T[t + 2]]) nT.push(s.T[t], s.T[t + 1], s.T[t + 2]);
    ohneInseln(s.P, nT, s.teil.art === 'm' ? 2.2e-4 : 0.8e-4);
    if (nT.length < 24) continue;
    const muskel = s.teil.art === 'm', { f, phi } = muskel || s.phi || s.teil.name.includes('tract') || s.teil.name.includes('tendon') ? fasern(s, alle) : { f: null, phi: null };
    const { netz, alt } = verdichte({ P: s.P, T: Uint32Array.from(nT) }), phase = f ? querlage(netz, Array.from(alt, i => f[i])) : new Float64Array(alt.length);
    const dick = Array.from(alt, i => dicke[nrS].d[i]);   // Dicke (Strahl nach innen bis zur Rückseite), geglättet: Maß für das Dickenwachstum
    const o = aus.P.length / 3, e = s.teil.einheit ? einheitIndex(s.teil.einheit, 'L') : 0, [sa, sb] = s.teil.sehnen ?? (s.teil.ursprung ? [0.012, 0.05] : [0.02, 0.03]);
    alt.forEach((i, j) => {
      const p = punkt(s.P, i), nn = punkt(N, i), [t, b] = basis(nn), a = add(p, nn, 0.0012);
      let zu = 0; for (const h of H96) { const d = baum.strahl(a, add(add([nn[0] * h[2], nn[1] * h[2], nn[2] * h[2]], t, h[0]), b, h[1]), 0.22); if (d < 0.22) zu += (1 - (d / 0.22) ** 0.8) ** 1; }
      let hell = 1 - zu / H96.length;
      if (s.teil.name.includes('trapezius')) { const o2 = trapez.filter(x => x.n !== s.teil.name).reduce((m, x) => Math.min(m, x.g.naechste(p, 1)[0]?.d ?? 1), 1); hell = mix(Math.max(hell, 0.72), hell, glatt(0.002, 0.008, o2)); }
      let se = 0;
      if (muskel) {
        const q = phi![i];
        se = s.sehne ? s.sehne[i] : Math.max(1 - glatt(0.6 * sa, 1.4 * sa, q), glatt(1 - 1.35 * sb, 1 - 0.75 * sb, q));
        if (s.teil.einheit === 'strecker') se = Math.max(se, glatt(l4 + 0.02, l4 - 0.03, p[1]));   // Sehnenplatte über dem Kreuzbein
        if (s.teil.name.includes('trapezius')) {   // Sehnenspiegel: Raute um den 7. Halswirbel (Gray 409)
          const r = Math.abs(p[0]) / 0.034 + Math.abs(p[1] - c7[1] + 0.012) / 0.075; se = Math.max(se, 1 - glatt(0.75, 1.1, r));
        }
      }
      aus.P.push(...p); aus.einheit.push(e); aus.gewebe.push(muskel ? 2 : s.teil.art === 's' ? 1 : 0); aus.sehne.push(se); aus.ao.push(hell);
      aus.bauch.push(muskel ? dick[j] * (1 - 0.8 * se) : e ? dick[j] : 0); aus.phase.push(phase[j]); aus.phi.push(phi ? klemme(phi[i]) : 0);
      const nah = koppel(s, p);
      for (let k = 0; k < 4; k++) { aus.nr.push(nah[k]?.i ?? nah[0].i); aus.gew.push(nah[k]?.w ?? 0); }
    });
    for (const i of netz.T) aus.T.push(i + o);
    if (!s.teil.mitte) aus.ohneSpiegel = { v: aus.P.length / 3, t: aus.T.length };
  }
  return aus;
}

// Spiegelpunkt je Körperpunkt (x → −x)
export function spiegelPunkte(P: ArrayLike<number>): Uint16Array {
  const g = new Punktgitter(P, Array.from({ length: P.length / 3 }, (_, i) => i), 0.01), out = new Uint16Array(P.length / 3); let max = 0;
  for (let i = 0; i < out.length; i++) { const [q] = g.naechste([-P[3 * i], P[3 * i + 1], P[3 * i + 2]], 1); out[i] = q.i; max = Math.max(max, q.d); }
  console.log('Spiegelfehler höchstens', (max * 1000).toFixed(2), 'mm');
  return out;
}

export function schreibe(a: Ausgabe, spiegel: Uint16Array): Buffer {
  const nv = a.P.length / 3, felder: Record<string, ArrayBufferView> = {
    pos: Int16Array.from(a.P, x => Math.round(x / QUANT)), nr: Uint16Array.from(a.nr), dreiecke: nv < 65536 ? Uint16Array.from(a.T) : Uint32Array.from(a.T), phase: Int16Array.from(a.phase, x => Math.round(klemme(x, -3.2, 3.2) / 1e-4)), spiegel,
    gew: Uint8Array.from(a.gew, x => Math.round(255 * x)), einheit: Uint8Array.from(a.einheit), gewebe: Uint8Array.from(a.gewebe), sehne: Uint8Array.from(a.sehne, x => Math.round(255 * klemme(x))),
    ao: Uint8Array.from(a.ao, x => Math.round(255 * klemme(x))), bauch: Uint8Array.from(a.bauch, x => Math.round(255 * klemme(x / 0.04))), phi: Uint8Array.from(a.phi, x => Math.round(255 * x)), tief: Uint8Array.from(a.tief, x => Math.round(255 * klemme(x / 0.04))),
  };
  const kopf: Record<string, unknown> = { version: 1, punkte: nv, quant: QUANT, bindung: BINDUNG, spiegelPunkte: a.ohneSpiegel.v, spiegelDreiecke: a.ohneSpiegel.t, felder: {} };
  let off = 0; for (const [k, v] of Object.entries(felder)) { off = (off + 3) & ~3; (kopf.felder as Record<string, unknown>)[k] = { off, n: (v as Uint8Array).length, typ: v.constructor.name }; off += v.byteLength; }
  let j = JSON.stringify(kopf); while (Buffer.byteLength(j) % 4) j += ' ';
  const len = Buffer.byteLength(j), out = Buffer.alloc(4 + len + off); out.writeUInt32LE(len, 0); out.write(j, 4);
  for (const [k, v] of Object.entries(felder)) Buffer.from(v.buffer, v.byteOffset, v.byteLength).copy(out, 4 + len + (kopf.felder as Record<string, { off: number }>)[k].off);
  return out;
}
const QUANT = 6e-5;

// Relief für die Hautansicht: Abstand Haut → Muskel je Texturpunkt, Hochpass (nur Formen unter ~4 cm). Graustufen, 128 = eben,
// eine Stufe = RELIEF_STUFE Meter. Haut und Unterhaut überspannen schmale Spalten, daher vorher weichgezeichnet
const RELIEF_STUFE = 7e-5;
export function backeRelief(st: Stueck[], zk: Ziel, G = 1024): Uint8Array {
  const P: number[] = [], T: number[] = [], Pa: number[] = [], Ta: number[] = [];
  for (const s of st) for (const sp of s.teil.mitte ? [1] : [1, -1]) for (const [p, t, ja] of [[P, T, s.teil.gruppe !== 'arm'], [Pa, Ta, ['arm', 'schulter'].includes(s.teil.gruppe)]] as [number[], number[], boolean][]) {
    if (!ja) continue; const o = p.length / 3; for (let i = 0; i < s.P.length; i += 3) p.push(sp * s.P[i], s.P[i + 1], s.P[i + 2]); for (const q of s.T) t.push(q + o);
  }
  const b = new Strahlbaum(P, T), ba = new Strahlbaum(Pa, Ta), { uv, quelle: q, dreiecke: D } = zk.daten.koerper, zone = hautZone(zk.daten);
  let H = new Float32Array(G * G), W = new Float32Array(G * G); const Z = new Float32Array(G * G); let mm = 0, zahl = 0;
  for (let t = 0; t < D.length; t += 3) {
    const e = [D[t], D[t + 1], D[t + 2]], X = e.map(i => uv[2 * i] * G - 0.5), Y = e.map(i => (1 - uv[2 * i + 1]) * G - 0.5), det = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(det) < 1e-9) continue;
    const pp = e.map(i => punkt(zk.P, q[i])), nn = e.map(i => punkt(zk.N, q[i])), arm = (zk.arm[q[e[0]]] + zk.arm[q[e[1]]] + zk.arm[q[e[2]]]) / 3 > 0.5;
    mm += Math.sqrt(laenge(cross(sub(pp[1], pp[0]), sub(pp[2], pp[0]))) / Math.abs(det)); zahl++;
    for (let y = Math.max(0, Math.ceil(Math.min(...Y) - 0.01)); y <= Math.min(G - 1, Math.max(...Y) + 0.01); y++) for (let x = Math.max(0, Math.ceil(Math.min(...X) - 0.01)); x <= Math.min(G - 1, Math.max(...X) + 0.01); x++) {
      const a = ((Y[1] - Y[2]) * (x - X[2]) + (X[2] - X[1]) * (y - Y[2])) / det, c = ((Y[2] - Y[0]) * (x - X[2]) + (X[0] - X[2]) * (y - Y[2])) / det, d = 1 - a - c; if (a < -0.01 || c < -0.01 || d < -0.01) continue;
      const g = [a, c, d], o: V3 = [0, 0, 0], n: V3 = [0, 0, 0]; let z = 0; for (let k = 0; k < 3; k++) { z += g[k] * zone[q[e[k]]]; for (let m = 0; m < 3; m++) { o[m] += g[k] * pp[k][m]; n[m] += g[k] * nn[k][m]; } }
      const N = norm(n), l = (arm ? ba : b).strahl(add(o, N, 0.012), [-N[0], -N[1], -N[2]], 0.05), i = y * G + x;
      H[i] = -Math.min(0.014, l === Infinity ? 0.014 : l - 0.012); W[i] = 1;
      // Hals nur angedeutet, Achsel und Schritt gar nicht: dort liegen Haut und Fett über den Lücken
      const hals = 0.65 * glatt(zk.marken.brustbein - 0.01, zk.marken.brustbein + 0.04, o[1]) * (Math.abs(o[0]) < 0.14 ? 1 : 0), dA = Math.hypot(Math.abs(o[0]) - zk.marken.schulter[0] + 0.015, o[1] - zk.marken.schulter[1] + 0.075), dS = Math.hypot(o[0] / 1.5, o[1] - zk.marken.huefte[1] + 0.05, 0.7 * o[2]);
      Z[i] = Math.max(z, hals, 1 - glatt(0.045, 0.085, dA), 1 - glatt(0.05, 0.12, dS));
    }
  }
  const weich = (A: Float32Array, sigma: number) => {      // normierte Faltung: nur innerhalb der UV-Inseln
    const r = Math.ceil(2.5 * sigma), K = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-(((k - r) / sigma) ** 2) / 2));
    const lauf = (B: Float32Array, dx: number, dy: number) => { const C = new Float32Array(B.length); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { let s = 0; for (let k = -r; k <= r; k++) { const xx = x + k * dx, yy = y + k * dy; if (xx >= 0 && yy >= 0 && xx < G && yy < G) s += K[k + r] * B[yy * G + xx]; } C[y * G + x] = s; } return C; };
    const A2 = lauf(lauf(A.map((v, i) => v * W[i]), 1, 0), 0, 1), W2 = lauf(lauf(W, 1, 0), 0, 1); return A2.map((v, i) => (W2[i] > 1e-4 ? v / W2[i] : 0));
  };
  const texel = mm / zahl, fein = weich(H, 0.0058 / texel), grob = weich(H, 0.03 / texel), Zw = weich(Z, 3);
  // an den Nähten der UV-Karte auf null auslaufen lassen, sonst springt das Relief dort
  const deckung = (() => { const V = W; W = new Float32Array(G * G).fill(1); const d = weich(V, 4); W = V; return d; })();
  console.log('Relief: ', (1000 * texel).toFixed(2), 'mm je Texturpunkt');
  // tiefe Gruben (Achsel, Leiste) weich begrenzen; außerhalb der UV-Inseln eben
  return Uint8Array.from(fein, (v, i) => { const x = v === 0 ? 0 : v - grob[i]; return Math.round(klemme(128 + glatt(0.55, 0.97, deckung[i]) * (1 - klemme(Zw[i])) * x / (1 + Math.abs(x) / 0.007) / RELIEF_STUFE, 0, 255)); });
}

export async function backeMuskeln(ordner: string, g: 'm' | 'w', nur = ''): Promise<{ netz: Buffer | null; relief: Uint8Array }> {
  const st = await ladeAlles(ordner), q = markenQuelle(ordner);
  st.push(baueLatissimus(ordner, st, q), ...baueKnie(st));
  const zk = zielKoerper(g), f = grobeEinpassung(q, zk, st);
  for (const s of st) for (let i = 0; i < s.P.length; i += 3) s.P.set(f(s, [s.P[i], s.P[i + 1], s.P[i + 2]]), i);
  feineEinpassung(st, zk, g);
  ordneSchichten(st, zk);
  const relief = backeRelief(st, zk); if (nur === 'relief') return { netz: null, relief };
  const a = fertigstellen(st, zk);
  console.log(g, 'halber Körper:', a.P.length / 3, 'Punkte,', a.T.length / 3, 'Dreiecke');
  return { netz: schreibe(a, spiegelPunkte(zk.daten.koerper.grund)), relief };
}

export { WIRBEL, Punktgitter, Strahlbaum, normalenVon, nachbarn };
