// Aussehen des Muskelmodells: Faserbündel, Sehnen, Knochen, Verschattung, Auswahl und Glühen.
import * as THREE from 'three';

const KOPF = /* glsl */`
varying vec4 vArt;        // Gewebe, Sehnenanteil, Verschattung, Lage längs der Faser
varying float vPhase;     // quer zur Faser (Meter)
varying vec3 vEinheitFarbe;
varying vec3 vWahl;       // gewählt, Glühen, hat Einheit
`;

export function muskelMaterial(einheiten: THREE.Texture, atlasRef: THREE.Vector3, akzent: THREE.Color) {
  const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0, clearcoat: 0.22, clearcoatRoughness: 0.38, side: THREE.DoubleSide });
  const uniforms = {
    uEinheiten: { value: einheiten }, uAtlasRef: { value: atlasRef }, uAkzent: { value: akzent }, uWahlFarbe: { value: akzent.clone().lerp(new THREE.Color('#ffffff'), 0.12) },
    uEntwicklung: { value: 0 }, uFaser: { value: 1 },
  };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${KOPF}\nattribute vec4 aArt;\nattribute float aPhase;\nattribute float aEinheit;\nuniform sampler2D uEinheiten;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vArt = aArt; vPhase = aPhase;
        ivec2 zelle = ivec2(int(aEinheit + 0.5), 0);
        vEinheitFarbe = texelFetch(uEinheiten, zelle, 0).rgb;
        vWahl = vec3(texelFetch(uEinheiten, zelle + ivec2(0, 1), 0).rg, step(0.5, aEinheit));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${KOPF}
        uniform vec3 uAtlasRef, uAkzent, uWahlFarbe;
        uniform float uEntwicklung, uFaser;
        float zufall(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float rausch(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(zufall(i), zufall(i + vec2(1, 0)), f.x), mix(zufall(i + vec2(0, 1)), zufall(i + vec2(1, 1)), f.x), f.y); }
        vec3 relief(vec3 pos, vec3 n, float h) {
          vec3 dpdx = dFdx(pos), dpdy = dFdy(pos), r1 = cross(dpdy, n), r2 = cross(n, dpdx);
          float det = dot(dpdx, r1);
          vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          return normalize(abs(det) * n - grad);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gewebe = vArt.x, langs = vArt.w;
        float breite = fwidth(vPhase);
        // Faserbündel: grob (~7 mm), mittel (~3 mm), fein (~1,2 mm); jede Stufe verschwindet, bevor sie flimmert
        float grob = rausch(vec2(vPhase / 0.007, langs * 3.0 + 7.0));
        float mittel = rausch(vec2(vPhase / 0.0030, langs * 5.0 + 31.0));
        float fein = rausch(vec2(vPhase / 0.0012, langs * 9.0 + 53.0));
        float aM = 1.0 - smoothstep(0.0008, 0.0022, breite), aF = 1.0 - smoothstep(0.0003, 0.0009, breite);
        float faser = (grob - 0.5) * 0.7 + (mittel - 0.5) * 0.9 * aM + (fein - 0.5) * 0.7 * aF;
        // Übergang Muskel → Sehne verzahnt sich entlang der Fasern
        float istMuskel = smoothstep(0.75, 0.95, gewebe), istKnochen = 1.0 - smoothstep(0.1, 0.3, gewebe);
        float sehne = max(smoothstep(0.24, 0.76, vArt.y + (fein - 0.5) * 0.16 * aF + (mittel - 0.5) * 0.24 + (grob - 0.5) * 0.06), 1.0 - istMuskel) * (1.0 - istKnochen);
        float muskel = istMuskel * (1.0 - sehne);
        vec3 fleisch = mix(vec3(0.200, 0.022, 0.018), vec3(0.560, 0.105, 0.075), clamp(0.52 + 0.75 * faser * uFaser, 0.0, 1.0));
        fleisch *= mix(vec3(1.0), vEinheitFarbe / uAtlasRef, 0.85 * vWahl.z);
        vec3 sehnig = mix(vec3(0.30, 0.175, 0.145), vec3(0.60, 0.465, 0.40), clamp(0.55 + 0.8 * faser, 0.0, 1.0));
        vec3 knochen = vec3(0.50, 0.405, 0.30) * (0.94 + 0.12 * rausch(vArt.zw * 40.0));
        vec3 entw = mix(vec3(0.10, 0.12, 0.18), vEinheitFarbe, vWahl.z) * (0.82 + 0.5 * faser * uFaser);
        fleisch = mix(fleisch, entw, uEntwicklung);
        sehnig = mix(sehnig, vec3(0.20, 0.235, 0.32) * (0.9 + 0.4 * faser), uEntwicklung);
        knochen = mix(knochen, vec3(0.24, 0.28, 0.37), uEntwicklung);
        vec3 farbe = fleisch * muskel + sehnig * sehne + knochen * istKnochen;
        farbe = mix(farbe, uWahlFarbe * (0.55 + 0.55 * clamp(0.5 + faser, 0.0, 1.0)), vWahl.x * (0.78 * muskel + 0.25 * sehne));
        // In den Furchen wird das Gewebe dunkel und satt statt grau
        float zu = vArt.z;
        farbe *= mix(vec3(0.30, 0.17, 0.17), vec3(1.0), smoothstep(0.05, 0.62, zu));
        diffuseColor.rgb = farbe;
        float hoehe = uFaser * (0.00075 * (grob - 0.5) + 0.00042 * (mittel - 0.5) * aM + 0.00016 * (fein - 0.5) * aF) * (muskel + 0.5 * sehne);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(0.6, 0.42, sehne), 0.47, muskel) + 0.25 * (1.0 - smoothstep(0.1, 0.5, zu));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = relief(-vViewPosition, normal, hoehe);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat *= (muskel + 0.5 * sehne) * smoothstep(0.15, 0.6, zu);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float ao = clamp(zu * 1.12, 0.0, 1.0);
        reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao;
        reflectedLight.directDiffuse *= mix(1.0, ao, 0.55); reflectedLight.directSpecular *= ao;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rand = pow(1.0 - clamp(abs(dot(nonPerturbedNormal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += uAkzent * (vWahl.y * 0.9 * muskel + vWahl.x * 0.22 + rand * 0.12 * zu);`);
  };
  return { mat, uniforms };
}
