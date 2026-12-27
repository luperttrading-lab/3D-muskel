// Zuordnung: Strukturen aus BodyParts3D (linke Körperseite) → Einheiten der App.
// art: m = Muskel, s = Sehne/Faszie, b = Knochen. gruppe steuert Einpassung und Kopplung (rumpf, schulter, arm, bein, hals).
// ziel = Dreiecke nach dem Vereinfachen; form: faecher = Fasern laufen auf einen Ansatz zu, sonst entlang der Längsachse.

export type Gruppe = 'rumpf' | 'schulter' | 'arm' | 'bein' | 'hals';
export interface Teil { name: string; einheit: string; art: 'm' | 's' | 'b'; gruppe: Gruppe; ziel: number; mitte?: boolean; ursprung?: string[]; ansatz?: string[]; sehnen?: [number, number] }

const m = (gruppe: Gruppe, einheit: string, ziel: number, namen: string[], extra: Partial<Teil> = {}): Teil[] => namen.map(name => ({ name, einheit, art: 'm' as const, gruppe, ziel, ...extra }));
const b = (gruppe: Gruppe, ziel: number, namen: string[], mitte = false): Teil[] => namen.map(name => ({ name, einheit: '', art: 'b' as const, gruppe, ziel, mitte }));

const BRUSTBEIN = ['Manubrium', 'Body of sternum', 'Xiphoid process', 'Left second costal cartilage', 'Left third costal cartilage', 'Left fourth costal cartilage', 'Left fifth costal cartilage', 'Left sixth costal cartilage'];
const HUM = ['Left humerus'], SCHULTERBLATT = ['Left scapula', 'Left clavicle'];
export const WIRBEL = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth'].map(n => `${n} thoracic vertebra`)
  .concat(['First', 'Second', 'Third', 'Fourth', 'Fifth'].map(n => `${n} lumbar vertebra`));
const HALSWIRBEL = ['Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'].map(n => `${n} cervical vertebra`);
const RIPPEN = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'].map(n => `Left ${n} rib`);

export const TEILE: Teil[] = [
  // Brust und Schulter
  ...m('schulter', 'brust_o', 1500, ['Clavicular part of left pectoralis major'], { ursprung: ['Left clavicle'], ansatz: HUM }),
  ...m('schulter', 'brust_u', 3600, ['Sternocostal part of left pectoralis major'], { ursprung: BRUSTBEIN, ansatz: HUM }),
  ...m('schulter', 'brust_u', 900, ['Abdominal part of left pectoralis major'], { ursprung: BRUSTBEIN, ansatz: HUM }),
  ...m('rumpf', '', 700, ['Left pectoralis minor']),
  ...m('rumpf', 'serratus', 4200, ['Left serratus anterior'], { ursprung: RIPPEN, ansatz: ['Left scapula'] }),
  ...m('schulter', 'delt_v', 1500, ['Clavicular part of left deltoid'], { ursprung: SCHULTERBLATT, ansatz: HUM }),
  ...m('schulter', 'delt_s', 1300, ['Acromial part of left deltoid'], { ursprung: SCHULTERBLATT, ansatz: HUM }),
  ...m('schulter', 'delt_h', 1500, ['Spinal part of left deltoid'], { ursprung: SCHULTERBLATT, ansatz: HUM }),
  ...m('schulter', 'rotatoren', 900, ['Left infraspinatus muscle', 'Left supraspinatus', 'Left teres major', 'Left teres minor'], { ursprung: ['Left scapula'], ansatz: HUM }),
  ...m('schulter', '', 500, ['Left subscapularis']),
  // Rücken
  ...m('rumpf', 'trapez_o', 3000, ['Descending part of left trapezius'], { ursprung: [...HALSWIRBEL, 'Occipital bone'], ansatz: SCHULTERBLATT }),
  ...m('rumpf', 'trapez_m', 2400, ['Transverse part of left trapezius'], { ursprung: [...HALSWIRBEL, ...WIRBEL.slice(0, 5)], ansatz: SCHULTERBLATT }),
  ...m('rumpf', 'trapez_m', 3200, ['Ascending part of left trapezius'], { ursprung: WIRBEL.slice(2), ansatz: SCHULTERBLATT }),
  ...m('rumpf', 'trapez_m', 1200, ['Left rhomboid major', 'Left rhomboid minor'], { ursprung: WIRBEL.slice(0, 8), ansatz: ['Left scapula'] }),
  ...m('rumpf', 'strecker', 2600, ['Left iliocostalis lumborum', 'Left longissimus thoracis']),
  ...m('rumpf', 'strecker', 900, ['Left iliocostalis thoracis', 'Left spinalis thoracis']),
  ...m('rumpf', '', 1200, ['Left serratus posterior inferior']),
  // Bauch (der äußere schräge Bauchmuskel trägt vorn auch das Relief des geraden)
  ...m('rumpf', 'bauch_s', 11000, ['Left external oblique']),
  { name: 'Linea alba', einheit: '', art: 's', gruppe: 'rumpf', ziel: 700, mitte: true },
  // Arm
  ...m('arm', 'bizeps', 1300, ['Long head of left biceps brachii', 'Short head of left biceps brachii'], { sehnen: [0.12, 0.16] }),
  ...m('arm', '', 300, ['Left coracobrachialis']),
  ...m('arm', 'brachialis', 1200, ['Left brachialis'], { sehnen: [0.04, 0.12] }),
  ...m('arm', 'trizeps', 1500, ['Lateral head of left triceps brachii', 'Long head of left triceps brachii'], { sehnen: [0.05, 0.2] }),
  ...m('arm', 'trizeps', 800, ['Medial head of left triceps brachii'], { sehnen: [0.02, 0.1] }),
  ...m('arm', 'brachiorad', 1300, ['Left brachioradialis'], { sehnen: [0.02, 0.42] }),
  ...m('arm', 'ua_beuger', 1100, ['Left flexor carpi radialis', 'Left palmaris longus', 'Humeral head of left flexor carpi ulnaris', 'Ulnar head of left flexor carpi ulnaris', 'Humeral head of left pronator teres'], { sehnen: [0.03, 0.4] }),
  ...m('arm', 'ua_beuger', 1500, ['Left flexor digitorum superficialis'], { sehnen: [0.02, 0.4] }),
  ...m('arm', 'ua_beuger', 500, ['Left flexor digitorum profundus', 'Left flexor pollicis longus', 'Left pronator quadratus', 'Ulnar head of left pronator teres'], { sehnen: [0.02, 0.35] }),
  ...m('arm', 'ua_strecker', 1100, ['Left extensor carpi radialis longus', 'Left extensor carpi radialis brevis', 'Left extensor digiti minimi', 'Left extensor carpi ulnaris', 'Left abductor pollicis longus', 'Left extensor pollicis brevis'], { sehnen: [0.03, 0.42] }),
  ...m('arm', 'ua_strecker', 1700, ['Left extensor digitorum'], { sehnen: [0.03, 0.45] }),
  ...m('arm', 'ua_strecker', 500, ['Left anconeus', 'Left supinator', 'Left extensor pollicis longus', 'Left extensor indicis'], { sehnen: [0.02, 0.3] }),
  // Hüfte und Bein
  ...m('bein', 'glut_max', 2300, ['Left gluteus maximus'], { ursprung: ['Left hip bone', 'Sacrum'], ansatz: ['Left femur', 'Left iliotibial tract'] }),
  ...m('bein', 'glut_med', 1500, ['Left gluteus medius'], { ursprung: ['Left hip bone'], ansatz: ['Left femur'] }),
  ...m('bein', 'glut_med', 900, ['Left tensor fasciae latae']),
  ...m('bein', 'glut_min', 300, ['Left gluteus minimus']),
  ...m('bein', 'rect_fem', 2000, ['Left rectus femoris'], { sehnen: [0.08, 0.16] }),
  ...m('bein', 'vast_lat', 2400, ['Left vastus lateralis'], { sehnen: [0.03, 0.1] }),
  ...m('bein', 'vast_med', 2000, ['Left vastus medialis'], { sehnen: [0.02, 0.05] }),
  ...m('bein', 'vast_int', 600, ['Left vastus intermedius']),
  ...m('bein', 'sartorius', 1700, ['Left sartorius'], { sehnen: [0.02, 0.08] }),
  ...m('bein', 'adduktoren', 1200, ['Left adductor longus', 'Left gracilis', 'Left pectineus'], { sehnen: [0.04, 0.1] }),
  ...m('bein', 'adduktoren', 1700, ['Left adductor magnus'], { sehnen: [0.02, 0.1] }),
  ...m('bein', 'adduktoren', 300, ['Left adductor brevis', 'Left adductor minimus']),
  ...m('bein', 'iliopsoas', 700, ['Left iliacus', 'Left psoas major']),
  ...m('bein', 'hamstrings', 1700, ['Long head of left biceps femoris', 'Left semitendinosus', 'Left semimembranosus'], { sehnen: [0.06, 0.2] }),
  ...m('bein', 'hamstrings', 700, ['Short head of left biceps femoris'], { sehnen: [0.02, 0.15] }),
  ...m('bein', 'gastro', 1700, ['Medial head of left gastrocnemius', 'Lateral head of left gastrocnemius'], { sehnen: [0.05, 0.08] }),
  ...m('bein', 'soleus', 1700, ['Left soleus'], { sehnen: [0.02, 0.12] }),
  ...m('bein', 'tibialis', 1300, ['Left tibialis anterior'], { sehnen: [0.02, 0.35] }),
  ...m('bein', '', 1100, ['Left fibularis longus', 'Left extensor digitorum longus'], { sehnen: [0.02, 0.38] }),
  ...m('bein', '', 600, ['Left fibularis brevis', 'Left extensor hallucis longus', 'Left flexor digitorum longus', 'Left flexor hallucis longus', 'Left tibialis posterior', 'Left popliteus', 'Left plantaris'], { sehnen: [0.02, 0.35] }),
  { name: 'Left iliotibial tract', einheit: 'vast_lat', art: 's', gruppe: 'bein', ziel: 2400 },
  { name: 'Left calcaneal tendon', einheit: '', art: 's', gruppe: 'bein', ziel: 900 },
  // Hals
  ...m('hals', '', 1700, ['Left sternocleidomastoid']),
  ...m('hals', '', 700, ['Left splenius capitis', 'Left levator scapulae', 'Left semispinalis capitis', 'Left omohyoid', 'Left sternohyoid']),
  // Knochen
  ...b('rumpf', 500, ['Manubrium', 'Body of sternum'], true), ...b('rumpf', 150, ['Xiphoid process'], true),
  ...b('schulter', 700, ['Left clavicle']), ...b('schulter', 1800, ['Left scapula']), ...b('arm', 1200, ['Left humerus']), ...b('arm', 600, ['Left ulna', 'Left radius']),
  ...b('bein', 1800, ['Left hip bone']), ...b('rumpf', 1500, ['Sacrum'], true), ...b('bein', 1200, ['Left femur']), ...b('bein', 1300, ['Left tibia']), ...b('bein', 500, ['Left fibula', 'Left patella']),
  ...b('rumpf', 300, RIPPEN), ...b('rumpf', 150, BRUSTBEIN.slice(3).concat(['Left seventh costal cartilage'])),
  ...b('rumpf', 350, WIRBEL, true), ...b('hals', 250, HALSWIRBEL, true),
];
