// 3D-Bühne: Kamera, Licht, Umgebung, Drehen/Zoomen und Kameraführung zu einem Muskel.
import { Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

export interface Kameraziel {
  azimut?: number;         // Drehung um die Hochachse (0 = von vorn)
  hoehe?: number;          // Blickziel in Metern
  abstand?: number;
  seitlich?: number;       // Blickziel seitlich der Körpermitte (Meter), z. B. zum Arm hin
  schluessel: number;      // neuer Wert = neue Fahrt
}

function Umgebung() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.22;
    return () => { scene.environment = null; env.dispose(); pm.dispose(); };
  }, [gl, scene]);
  return null;
}

// Das Studiolicht dreht sich mit der Kamera, als stünde die Figur auf einer Drehscheibe: So zeichnen sich die Muskeln von hinten
// und von der Seite genauso ab wie von vorn. Bezug ist die Startansicht (Azimut 0,35).
function Licht({ children }: { children: ReactNode }) {
  const gruppe = useRef<THREE.Group>(null), { camera } = useThree();
  useFrame(() => { if (gruppe.current) gruppe.current.rotation.y = Math.atan2(camera.position.x, camera.position.z + 0.11) - 0.35; });
  return <group ref={gruppe}>{children}</group>;
}

function Boden({ akzent }: { akzent: string }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    r.addColorStop(0, 'rgba(0,0,0,0.65)'); r.addColorStop(0.35, 'rgba(0,0,0,0.35)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = akzent; g.globalAlpha = 0.85; g.lineWidth = 3;
    g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.25; g.lineWidth = 10; g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [akzent]);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, -0.11]} raycast={() => null}>
      <planeGeometry args={[1.25, 1.25]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} />
    </mesh>
  );
}

function Fuehrung({ ziel, mitte, steuerung }: { ziel?: Kameraziel; mitte: THREE.Vector3; steuerung: React.RefObject<OrbitControlsImpl | null> }) {
  const fahrt = useRef<{ az0: number; az1: number; h0: number; h1: number; x0: number; x1: number; d0: number; d1: number; t: number } | null>(null);
  const { camera, invalidate } = useThree();
  // Eine beim Aufbau schon vorhandene Fahrt (z. B. von der vorigen Seite) nicht wiederholen
  const ersteFahrt = useRef(ziel?.schluessel);
  useEffect(() => {
    const c = steuerung.current;
    if (!ziel || !c || ziel.schluessel === ersteFahrt.current) return;
    const az0 = c.getAzimuthalAngle();
    let az1 = ziel.azimut ?? az0;
    while (az1 - az0 > Math.PI) az1 -= 2 * Math.PI;
    while (az1 - az0 < -Math.PI) az1 += 2 * Math.PI;
    fahrt.current = { az0, az1, h0: c.target.y, h1: ziel.hoehe ?? c.target.y, x0: c.target.x, x1: mitte.x + (ziel.seitlich ?? 0), d0: camera.position.distanceTo(c.target), d1: ziel.abstand ?? camera.position.distanceTo(c.target), t: 0 };
    invalidate();
  }, [ziel?.schluessel]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    const f = fahrt.current, c = steuerung.current;
    if (!f || !c) return;
    f.t = Math.min(1, f.t + dt / 0.9);
    const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
    const az = f.az0 + (f.az1 - f.az0) * e, h = f.h0 + (f.h1 - f.h0) * e, x = f.x0 + (f.x1 - f.x0) * e, d = f.d0 + (f.d1 - f.d0) * e;
    const polar = c.getPolarAngle();
    c.target.set(x, h, mitte.z);
    camera.position.set(x + d * Math.sin(polar) * Math.sin(az), h + d * Math.cos(polar), mitte.z + d * Math.sin(polar) * Math.cos(az));
    c.update();
    if (f.t >= 1) fahrt.current = null; else invalidate();
  });
  return null;
}

interface BuehneProps {
  children: ReactNode;
  groesse: number;
  akzent: string;
  ziel?: Kameraziel;
  startAzimut?: number;
  abstand?: number;
  onFehler?: (e: string) => void;
  bewegung?: boolean;
  className?: string;
  ladeAnzeige?: ReactNode;
  onDaneben?: () => void;
  bildVersatz?: number;    // Figur um so viele CSS-Pixel nach rechts schieben (Platz für Bedienelemente links)
  schatten?: boolean;      // Schattenwurf des Hauptlichts (Standard: an)
}

// Verschiebt die Bildmitte, ohne die Drehachse zu ändern: von vorn und hinten bleibt die Figur gleich versetzt
function BildVersatz({ px }: { px: number }) {
  const { camera, size, invalidate } = useThree();
  useEffect(() => {
    const c = camera as THREE.PerspectiveCamera;
    if (px) c.setViewOffset(size.width, size.height, -px, 0, size.width, size.height); else c.clearViewOffset();
    c.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, px, invalidate]);
  return null;
}

export function Buehne({ children, groesse, akzent, ziel, startAzimut = 0.35, abstand, onFehler, bewegung = true, className, ladeAnzeige, onDaneben, bildVersatz = 0, schatten = true }: BuehneProps) {
  const steuerung = useRef<OrbitControlsImpl>(null);
  const mitte = useMemo(() => new THREE.Vector3(0, groesse * 0.53, -0.11), [groesse]);
  const d = abstand ?? groesse * 2.25;
  const start: [number, number, number] = [Math.sin(startAzimut) * d, mitte.y + 0.12, mitte.z + Math.cos(startAzimut) * d];
  return (
    <Canvas
      className={className}
      shadows={schatten ? { type: THREE.PCFShadowMap } : false}
      dpr={[1, 2]}
      frameloop="demand"
      onPointerMissed={onDaneben}
      camera={{ fov: 30, near: 0.05, far: 30, position: start }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 0.92;
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onFehler?.('WebGL-Kontext verloren – die Darstellung wird neu aufgebaut.'); });
      }}
    >
      <Umgebung />
      <Licht>
      <hemisphereLight args={['#d5e0ff', '#3a281f', 0.8]} />
      {/* Hauptlicht steil von oben vorn, wie im Studio: Brust, Bauch und Schultern werfen Schatten nach unten, das zeigt die Muskelform */}
      <directionalLight position={[1.7, 3.7, 2.0]} intensity={2.5} color="#fff1e4" castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0005} shadow-normalBias={0.014} shadow-radius={6} shadow-intensity={0.7}
        shadow-camera-left={-1.3} shadow-camera-right={1.3} shadow-camera-top={1.3} shadow-camera-bottom={-1.3} shadow-camera-near={0.5} shadow-camera-far={9} />
      <directionalLight position={[-2.6, 1.2, 1.4]} intensity={0.36} color="#c2d0ff" />
      <directionalLight position={[-1.5, 2.4, -2.6]} intensity={1.15} color="#e3e9ff" />
      </Licht>
      <Suspense fallback={ladeAnzeige ?? null}>
        {children}
      </Suspense>
      <Boden akzent={akzent} />
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, 0]} receiveShadow raycast={() => null}>
        <planeGeometry args={[4, 4]} />
        <shadowMaterial transparent opacity={0.3} depthWrite={false} />
      </mesh>
      <OrbitControls ref={steuerung} target={mitte} enablePan={false} minDistance={0.7} maxDistance={6.5}
        minPolarAngle={0.35} maxPolarAngle={1.75} enableDamping={bewegung} dampingFactor={0.12} rotateSpeed={0.7} zoomSpeed={0.8} />
      <Fuehrung ziel={ziel} mitte={mitte} steuerung={steuerung} />
      <BildVersatz px={bildVersatz} />
    </Canvas>
  );
}
