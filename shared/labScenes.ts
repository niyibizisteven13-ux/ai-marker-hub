import { parseScene, type Scene, type Vec3 } from './labScene';

/**
 * Built-in scenes. They use exactly the format the AI writes, so they double as worked examples and prove that one engine covers very
 * different subjects (anatomy, astronomy, chemistry, architecture).
 */

const BLUE = '#4f86f7', BLUE_D = '#2b5fd0', RED = '#e0384a', RED_L = '#f26a74', RED_D = '#a8202f', GOLD = '#ffd166', TEAL = '#4fd1a5';
const v = (x: number, y: number, z: number): Vec3 => [x, y, z];
const pulse = (target: string, from: number, peak: number, to: number, scale: Vec3, at = 0) => ({
  target, prop: 'scale' as const, keys: [{ t: 0, v: [1, 1, 1] }, { t: from, v: [1, 1, 1] }, { t: at || (from + to) / 2, v: scale }, { t: to, v: [1, 1, 1] }, { t: peak, v: [1, 1, 1] }],
});

/* ---------------------------------------------------------------- the heart (one beat = 6 seconds, shown slowly on purpose) */
const heart = {
  title: 'How the heart pumps blood', topic: 'Biology', duration: 6,
  camera: { pos: v(0.4, 0.4, 7.2), target: v(0.1, 0.35, 0) },
  hiddenLayers: ['Valves'],
  parts: [
    { id: 'lv', kind: 'sphere', size: [1], pos: v(0.5, -0.55, 0), scale: v(0.95, 1.4, 0.9), color: RED, layer: 'Muscle', label: 'Left ventricle', info: 'The strongest chamber. Its thick wall squeezes oxygen-rich blood out through the aorta to the whole body.' },
    { id: 'rv', kind: 'sphere', size: [1], pos: v(-0.45, -0.45, 0.35), scale: v(0.85, 1.2, 0.75), color: RED_L, layer: 'Muscle', label: 'Right ventricle', info: 'Pumps oxygen-poor blood to the lungs through the pulmonary artery.' },
    { id: 'ra', kind: 'sphere', size: [1], pos: v(-0.95, 0.55, 0.1), scale: v(0.62, 0.62, 0.55), color: BLUE, layer: 'Muscle', label: 'Right atrium', info: 'Receives oxygen-poor blood coming back from the body.' },
    { id: 'la', kind: 'sphere', size: [1], pos: v(0.95, 0.7, -0.3), scale: v(0.6, 0.52, 0.5), color: RED_L, layer: 'Muscle', label: 'Left atrium', info: 'Receives oxygen-rich blood from the lungs.' },
    { id: 'septum', kind: 'box', size: [0.12, 2.1, 1.1], pos: v(0.02, -0.4, 0.05), rot: v(0, 0, 0.12), color: RED_D, layer: 'Muscle', info: 'The wall (septum) that keeps oxygen-rich and oxygen-poor blood apart.' },
    { id: 'aorta', kind: 'tube', path: [v(0.4, 0.2, 0), v(0.35, 1.2, -0.1), v(0, 1.95, -0.2), v(-0.6, 1.5, -0.3), v(-0.7, 0.7, -0.35)], radius: 0.2, color: RED, layer: 'Vessels', label: 'Aorta', info: 'The largest artery. It carries oxygen-rich blood from the heart to the body.' },
    { id: 'pa', kind: 'tube', path: [v(-0.4, 0.2, 0.4), v(-0.3, 1.0, 0.45), v(-0.9, 1.7, 0.4)], radius: 0.16, color: BLUE_D, layer: 'Vessels', label: 'Pulmonary artery', info: 'Carries oxygen-poor blood from the right ventricle to the lungs.' },
    { id: 'pa2', kind: 'tube', path: [v(-0.3, 1.0, 0.45), v(0.5, 1.7, 0.4)], radius: 0.14, color: BLUE_D, layer: 'Vessels' },
    { id: 'svc', kind: 'tube', path: [v(-1.35, 2.0, 0.1), v(-1.25, 1.2, 0.1), v(-1.05, 0.75, 0.1)], radius: 0.16, color: BLUE, layer: 'Vessels', label: 'Vena cava', info: 'The big vein bringing oxygen-poor blood back from the body.' },
    { id: 'ivc', kind: 'tube', path: [v(-1.3, -1.7, 0.1), v(-1.15, -0.6, 0.1), v(-1.0, 0.35, 0.1)], radius: 0.16, color: BLUE, layer: 'Vessels' },
    { id: 'pv1', kind: 'tube', path: [v(2.1, 1.45, -0.3), v(1.5, 1.0, -0.3), v(1.1, 0.75, -0.3)], radius: 0.12, color: RED_L, layer: 'Vessels', label: 'Pulmonary veins', info: 'Bring oxygen-rich blood from the lungs to the left atrium.' },
    { id: 'pv2', kind: 'tube', path: [v(2.0, 0.3, -0.3), v(1.5, 0.5, -0.3), v(1.1, 0.65, -0.3)], radius: 0.12, color: RED_L, layer: 'Vessels' },
    { id: 'tricuspid', kind: 'cylinder', size: [0.34, 0.05], pos: v(-0.7, 0.1, 0.25), rot: v(1.2, 0, 0.5), color: TEAL, layer: 'Valves', label: 'Tricuspid valve', info: 'Lets blood go from the right atrium into the right ventricle, and not back.' },
    { id: 'mitral', kind: 'cylinder', size: [0.32, 0.05], pos: v(0.68, 0.2, -0.1), rot: v(1.2, 0, -0.5), color: TEAL, layer: 'Valves', label: 'Mitral valve', info: 'Lets blood go from the left atrium into the left ventricle, and not back.' },
    { id: 'aortic', kind: 'cylinder', size: [0.26, 0.05], pos: v(0.4, 0.3, 0), rot: v(1.5, 0, 0), color: GOLD, layer: 'Valves', label: 'Aortic valve', info: 'Opens when the left ventricle squeezes, then shuts so blood cannot fall back.' },
    { id: 'pulmonic', kind: 'cylinder', size: [0.24, 0.05], pos: v(-0.4, 0.3, 0.4), rot: v(1.5, 0, 0), color: GOLD, layer: 'Valves', label: 'Pulmonary valve', info: 'Opens when the right ventricle squeezes, then shuts.' },
  ],
  tracks: [
    pulse('ra', 0.1, 6, 0.9, v(0.84, 0.84, 0.84), 0.45), pulse('la', 0.1, 6, 0.9, v(0.84, 0.84, 0.84), 0.45),
    pulse('lv', 1.0, 6, 2.3, v(0.86, 0.8, 0.86), 1.5), pulse('rv', 1.0, 6, 2.3, v(0.87, 0.82, 0.87), 1.5),
    { target: 'aorta', prop: 'color', keys: [{ t: 0, v: RED }, { t: 1.0, v: RED }, { t: 1.5, v: '#ff7480' }, { t: 2.3, v: RED }] },
    { target: 'pa', prop: 'color', keys: [{ t: 0, v: BLUE_D }, { t: 1.0, v: BLUE_D }, { t: 1.5, v: '#6f9bff' }, { t: 2.3, v: BLUE_D }] },
    // valves: the two between atria and ventricles shut ("lub") when the ventricles squeeze; the two exits open then shut ("dub")
    { target: 'tricuspid', prop: 'color', keys: [{ t: 0, v: TEAL }, { t: 0.9, v: TEAL }, { t: 1.1, v: '#e8604c' }, { t: 2.4, v: '#e8604c' }, { t: 2.6, v: TEAL }] },
    { target: 'mitral', prop: 'color', keys: [{ t: 0, v: TEAL }, { t: 0.9, v: TEAL }, { t: 1.1, v: '#e8604c' }, { t: 2.4, v: '#e8604c' }, { t: 2.6, v: TEAL }] },
    { target: 'aortic', prop: 'color', keys: [{ t: 0, v: '#e8604c' }, { t: 1.0, v: '#e8604c' }, { t: 1.2, v: TEAL }, { t: 2.3, v: TEAL }, { t: 2.5, v: '#e8604c' }] },
    { target: 'pulmonic', prop: 'color', keys: [{ t: 0, v: '#e8604c' }, { t: 1.0, v: '#e8604c' }, { t: 1.2, v: TEAL }, { t: 2.3, v: TEAL }, { t: 2.5, v: '#e8604c' }] },
  ],
  flows: [
    { id: 'f_vena', path: [v(-1.35, 2.0, 0.1), v(-1.25, 1.2, 0.1), v(-1.0, 0.7, 0.1), v(-0.95, 0.55, 0.1)], color: '#7fa8ff', count: 8, speed: 0.55, size: 0.07, layer: 'Blood' },
    { id: 'f_ivc', path: [v(-1.3, -1.7, 0.1), v(-1.15, -0.6, 0.1), v(-1.0, 0.35, 0.1), v(-0.95, 0.55, 0.1)], color: '#7fa8ff', count: 8, speed: 0.55, size: 0.07, layer: 'Blood' },
    { id: 'f_ra_rv', path: [v(-0.95, 0.55, 0.1), v(-0.7, 0.1, 0.25), v(-0.45, -0.45, 0.35)], color: '#7fa8ff', count: 6, speed: 1, size: 0.08, layer: 'Blood', when: [0.1, 1.0] },
    { id: 'f_rv_pa', path: [v(-0.45, -0.45, 0.35), v(-0.4, 0.3, 0.4), v(-0.3, 1.0, 0.45), v(-0.9, 1.7, 0.4)], color: '#7fa8ff', count: 9, speed: 1, size: 0.08, layer: 'Blood', when: [1.0, 2.4] },
    { id: 'f_pv', path: [v(2.1, 1.45, -0.3), v(1.5, 1.0, -0.3), v(1.1, 0.75, -0.3), v(0.95, 0.7, -0.3)], color: '#ff9aa2', count: 8, speed: 0.55, size: 0.07, layer: 'Blood' },
    { id: 'f_la_lv', path: [v(0.95, 0.7, -0.3), v(0.68, 0.2, -0.1), v(0.5, -0.55, 0)], color: '#ff9aa2', count: 6, speed: 1, size: 0.08, layer: 'Blood', when: [0.1, 1.0] },
    { id: 'f_lv_ao', path: [v(0.5, -0.55, 0), v(0.4, 0.3, 0), v(0.35, 1.2, -0.1), v(0, 1.95, -0.2), v(-0.6, 1.5, -0.3), v(-0.7, 0.7, -0.35)], color: '#ff9aa2', count: 10, speed: 1, size: 0.09, layer: 'Blood', when: [1.0, 2.4] },
  ],
  steps: [
    { title: 'Meet the heart', caption: 'Four chambers: two atria on top that receive blood, and two ventricles below that pump it out. Blue shows oxygen-poor blood, red shows oxygen-rich blood.', seconds: 8, camera: { pos: v(0.4, 0.4, 7.2), target: v(0.1, 0.35, 0) }, highlight: ['ra', 'la', 'rv', 'lv'] },
    { title: 'Blood comes back', caption: 'Oxygen-poor blood returns from the body through the vena cava and fills the right atrium. Oxygen-rich blood returns from the lungs into the left atrium.', seconds: 8, camera: { pos: v(-1.6, 1.0, 6.2), target: v(-0.3, 0.6, 0) }, highlight: ['svc', 'ivc', 'ra', 'pv1', 'pv2', 'la'], window: [3.0, 6.0] },
    { title: 'The atria squeeze', caption: 'The two atria contract together and push blood down into the ventricles through the open valves.', seconds: 8, camera: { pos: v(0.2, 1.0, 6.4), target: v(0.1, 0.5, 0) }, highlight: ['ra', 'la'], window: [0, 1.1] },
    { title: 'The ventricles pump', caption: 'Now the ventricles squeeze hard. The right one sends blood to the lungs. The left one, the strongest, sends it to the whole body through the aorta.', seconds: 10, camera: { pos: v(0.3, 0.8, 6.8), target: v(0.1, 0.5, 0) }, highlight: ['rv', 'lv', 'pa', 'aorta'], window: [1.0, 2.5] },
    { title: 'Lub-dub', caption: 'Valves keep blood moving one way. They shut with a "lub" (between atria and ventricles) and a "dub" (at the exits). That is the sound of a heartbeat.', seconds: 10, camera: { pos: v(0.2, 0.9, 5.2), target: v(0, 0.3, 0.2) }, highlight: ['tricuspid', 'mitral', 'aortic', 'pulmonic'], layers: ['Muscle', 'Vessels', 'Valves', 'Blood'], window: [0.5, 3.0] },
    { title: 'One whole heartbeat', caption: 'Fill, squeeze, rest. Your heart does this about 70 times every minute, all your life. Drag to turn the heart around.', seconds: 8, camera: { pos: v(2.8, 0.8, 6.4), target: v(0.1, 0.35, 0) }, layers: ['Muscle', 'Vessels', 'Blood'] },
  ],
  quiz: [
    { q: 'Which chamber pumps blood to the whole body?', options: ['Right atrium', 'Left ventricle', 'Right ventricle', 'Left atrium'], answer: 1, explain: 'The left ventricle has the thickest wall because it must push blood all the way round the body.' },
    { q: 'What colour is oxygen-poor blood in this model?', options: ['Red', 'Green', 'Blue', 'Yellow'], answer: 2, explain: 'Blue is used to show blood that has given its oxygen to the body. (Real blood is always some shade of red.)' },
    { q: 'What do the valves do?', options: ['Make blood faster', 'Stop blood flowing backwards', 'Store blood', 'Add oxygen'], answer: 1, explain: 'Valves open one way only, so blood keeps moving forward.' },
  ],
};

/* ---------------------------------------------------------------- solar system (orbits, scale not true) */
const planet = (id: string, label: string, r: number, orbit: number, period: number, color: string, phase: number, info: string) => ({ id, kind: 'sphere' as const, size: [r], pos: v(orbit, 0, 0), color, layer: 'Planets', label, info });
const solar = {
  title: 'The Solar System', topic: 'Astronomy', duration: 12,
  camera: { pos: v(0, 9, 13), target: v(0, 0, 0) },
  parts: [
    { id: 'sun', kind: 'sphere', size: [1.3], color: '#ffb02e', glow: 0.9, layer: 'Sun', label: 'Sun', info: 'A star. Its gravity holds the planets in orbit and its light warms them.' },
    planet('mercury', 'Mercury', 0.17, 2.2, 4, '#b5a9a0', 0, 'The smallest planet and the closest to the Sun.'),
    planet('venus', 'Venus', 0.3, 3.2, 8, '#e8c07a', 1, 'The hottest planet, wrapped in thick clouds.'),
    planet('earth', 'Earth', 0.33, 4.4, 12, '#3f7fe8', 2, 'Our home, the only planet known to have life.'),
    planet('mars', 'Mars', 0.24, 5.6, 18, '#d35a3a', 3, 'The red planet, with the biggest volcano in the solar system.'),
    planet('jupiter', 'Jupiter', 0.85, 8, 30, '#d9a56b', 4, 'The largest planet, a giant ball of gas.'),
    planet('saturn', 'Saturn', 0.7, 10.2, 40, '#e6cf94', 5, 'Famous for its bright rings.'),
    { id: 'ring', kind: 'torus', size: [1.15, 0.06], pos: v(10.2, 0, 0), rot: v(1.35, 0, 0), color: '#d8c79a', layer: 'Planets' },
    ...['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn'].map((p, i) => ({ id: `orbit_${p}`, kind: 'torus' as const, size: [[2.2, 3.2, 4.4, 5.6, 8, 10.2][i], 0.012], rot: v(Math.PI / 2, 0, 0), color: '#5b6b82', opacity: 0.55, layer: 'Orbits' })),
  ],
  motions: [
    { target: 'sun', kind: 'spin', axis: 'y', period: 25 },
    ...[['mercury', 2.2, 4], ['venus', 3.2, 8], ['earth', 4.4, 12], ['mars', 5.6, 18], ['jupiter', 8, 30], ['saturn', 10.2, 40]].map(([t, r, p], i) => ({ target: t as string, kind: 'orbit' as const, axis: 'y' as const, period: p as number, radius: r as number, phase: i })),
    { target: 'ring', kind: 'orbit', axis: 'y', period: 40, radius: 10.2, phase: 5 },
  ],
  steps: [
    { title: 'A star and its planets', caption: 'The Sun is at the centre. Planets travel round it in paths called orbits. The closer a planet is, the faster it goes.', seconds: 9, highlight: ['sun'] },
    { title: 'The rocky planets', caption: 'Mercury, Venus, Earth and Mars are small and rocky, and they are the closest to the Sun.', seconds: 8, camera: { pos: v(0, 6, 9), target: v(0, 0, 0) }, highlight: ['mercury', 'venus', 'earth', 'mars'] },
    { title: 'The giants', caption: 'Jupiter and Saturn are giants made mostly of gas. Far from the Sun, they take many years to go round once.', seconds: 9, camera: { pos: v(0, 9, 17), target: v(4, 0, 0) }, highlight: ['jupiter', 'saturn'] },
    { title: 'Orbits', caption: 'Each planet follows its own path. Turn on the Orbits layer to see them. Sizes and distances here are not to scale.', seconds: 8, layers: ['Sun', 'Planets', 'Orbits'] },
  ],
  quiz: [
    { q: 'Which planet is closest to the Sun?', options: ['Venus', 'Mercury', 'Earth', 'Mars'], answer: 1, explain: 'Mercury is the closest, and it has the shortest year.' },
    { q: 'Which planet has bright rings?', options: ['Mars', 'Jupiter', 'Saturn', 'Earth'], answer: 2, explain: 'Saturn is famous for its rings of ice and rock.' },
  ],
};

/* ---------------------------------------------------------------- water molecule (chemistry) */
const water = {
  title: 'A water molecule (H₂O)', topic: 'Chemistry', duration: 8,
  camera: { pos: v(0, 1, 6), target: v(0, 0, 0) },
  parts: [
    { id: 'o', kind: 'sphere', size: [0.75], pos: v(0, 0, 0), color: '#e0384a', layer: 'Atoms', label: 'Oxygen (O)', info: 'One oxygen atom. It pulls the shared electrons toward itself, so it is slightly negative.' },
    { id: 'h1', kind: 'sphere', size: [0.45], pos: v(-1.15, -0.85, 0), color: '#f4f7fb', layer: 'Atoms', label: 'Hydrogen (H)', info: 'A hydrogen atom, slightly positive.' },
    { id: 'h2', kind: 'sphere', size: [0.45], pos: v(1.15, -0.85, 0), color: '#f4f7fb', layer: 'Atoms', label: 'Hydrogen (H)', info: 'A hydrogen atom, slightly positive.' },
    { id: 'b1', kind: 'cylinder', size: [0.12, 1.45], pos: v(-0.58, -0.43, 0), rot: v(0, 0, 0.64), color: '#9fb0c4', layer: 'Bonds', label: 'Covalent bond', info: 'A bond where two atoms share a pair of electrons.' },
    { id: 'b2', kind: 'cylinder', size: [0.12, 1.45], pos: v(0.58, -0.43, 0), rot: v(0, 0, -0.64), color: '#9fb0c4', layer: 'Bonds' },
    { id: 'cloud', kind: 'sphere', size: [1.9], pos: v(0, -0.3, 0), color: '#4fd1a5', opacity: 0.14, layer: 'Electron cloud', info: 'Where the electrons are most likely to be found.' },
  ],
  motions: [{ target: 'cloud', kind: 'spin', axis: 'y', period: 8 }],
  tracks: [
    { target: 'h1', prop: 'pos', keys: [{ t: 0, v: [0, 0, 0] }, { t: 2, v: [-0.06, 0.05, 0.04] }, { t: 4, v: [0, 0, 0] }, { t: 6, v: [0.05, -0.04, -0.03] }, { t: 8, v: [0, 0, 0] }] },
    { target: 'h2', prop: 'pos', keys: [{ t: 0, v: [0, 0, 0] }, { t: 2, v: [0.06, 0.05, -0.04] }, { t: 4, v: [0, 0, 0] }, { t: 6, v: [-0.05, -0.04, 0.03] }, { t: 8, v: [0, 0, 0] }] },
  ],
  steps: [
    { title: 'Three atoms', caption: 'A water molecule has one oxygen atom (red) and two hydrogen atoms (white).', seconds: 7, highlight: ['o', 'h1', 'h2'] },
    { title: 'Shared electrons', caption: 'The atoms are held together by bonds, where each pair of atoms shares electrons.', seconds: 7, highlight: ['b1', 'b2'], layers: ['Atoms', 'Bonds'] },
    { title: 'The electron cloud', caption: 'The shared electrons sit nearer the oxygen. That makes the oxygen end slightly negative and the hydrogen ends slightly positive.', seconds: 9, layers: ['Atoms', 'Bonds', 'Electron cloud'], highlight: ['cloud'] },
  ],
  quiz: [{ q: 'How many hydrogen atoms are in one water molecule?', options: ['1', '2', '3', '4'], answer: 1, explain: 'H₂O: two hydrogens and one oxygen.' }],
};

/* ---------------------------------------------------------------- a small building (architecture, built layer by layer) */
const building = {
  title: 'How a small house is built', topic: 'Architecture', duration: 8,
  camera: { pos: v(7, 5, 9), target: v(0, 1.2, 0) },
  hiddenLayers: [],
  parts: [
    { id: 'ground', kind: 'plane', size: [16, 16], rot: v(-Math.PI / 2, 0, 0), pos: v(0, -0.01, 0), color: '#2b3a2f', layer: 'Site' },
    { id: 'found', kind: 'box', size: [6.4, 0.5, 5.2], pos: v(0, 0.25, 0), color: '#8a8f98', layer: 'Foundation', label: 'Foundation', info: 'A strong concrete base that spreads the weight of the house onto the ground.' },
    { id: 'wall_f', kind: 'box', size: [6, 2.6, 0.25], pos: v(0, 1.8, 2.4), color: '#e9dcc3', layer: 'Walls', label: 'Walls', info: 'Walls carry the roof and divide the house into rooms.' },
    { id: 'wall_b', kind: 'box', size: [6, 2.6, 0.25], pos: v(0, 1.8, -2.4), color: '#e9dcc3', layer: 'Walls' },
    { id: 'wall_l', kind: 'box', size: [0.25, 2.6, 5], pos: v(-2.9, 1.8, 0), color: '#e2d3b6', layer: 'Walls' },
    { id: 'wall_r', kind: 'box', size: [0.25, 2.6, 5], pos: v(2.9, 1.8, 0), color: '#e2d3b6', layer: 'Walls' },
    { id: 'door', kind: 'box', size: [0.9, 1.9, 0.12], pos: v(-1.2, 1.2, 2.55), color: '#7a4a2b', layer: 'Walls', label: 'Door' },
    { id: 'win1', kind: 'box', size: [1.1, 1, 0.12], pos: v(1.2, 1.9, 2.55), color: '#8fd3ff', opacity: 0.75, layer: 'Walls', label: 'Window', info: 'Windows let in light and fresh air.' },
    { id: 'beam', kind: 'box', size: [6.4, 0.2, 0.3], pos: v(0, 3.2, 0), color: '#a9743f', layer: 'Roof', label: 'Roof beam', info: 'A beam that holds the roof up along its length.' },
    { id: 'roof_l', kind: 'box', size: [3.8, 0.18, 5.6], pos: v(-1.55, 3.9, 0), rot: v(0, 0, 0.45), color: '#b0533c', layer: 'Roof', label: 'Roof', info: 'A sloping roof sheds rain away from the walls.' },
    { id: 'roof_r', kind: 'box', size: [3.8, 0.18, 5.6], pos: v(1.55, 3.9, 0), rot: v(0, 0, -0.45), color: '#b0533c', layer: 'Roof' },
    { id: 'table', kind: 'box', size: [1.4, 0.1, 0.8], pos: v(0.8, 1.0, -0.6), color: '#c79a62', layer: 'Interior', label: 'Table' },
    { id: 'leg1', kind: 'cylinder', size: [0.05, 0.7], pos: v(0.2, 0.65, -0.9), color: '#c79a62', layer: 'Interior' },
    { id: 'leg2', kind: 'cylinder', size: [0.05, 0.7], pos: v(1.4, 0.65, -0.3), color: '#c79a62', layer: 'Interior' },
  ],
  motions: [],
  steps: [
    { title: 'Start with the ground', caption: 'Every building starts with the site and a strong foundation.', seconds: 7, layers: ['Site', 'Foundation'], highlight: ['found'], camera: { pos: v(7, 5, 9), target: v(0, 0.5, 0) } },
    { title: 'Raise the walls', caption: 'Walls go up on the foundation. They hold the weight above and make the rooms.', seconds: 7, layers: ['Site', 'Foundation', 'Walls'], highlight: ['wall_f', 'door', 'win1'] },
    { title: 'Add the roof', caption: 'A beam and sloping roof panels close the building and keep the rain out.', seconds: 7, layers: ['Site', 'Foundation', 'Walls', 'Roof'], highlight: ['beam', 'roof_l', 'roof_r'], camera: { pos: v(-7, 6, 9), target: v(0, 2, 0) } },
    { title: 'Look inside', caption: 'Hide the roof and walls to see how the rooms and furniture sit inside the structure.', seconds: 7, layers: ['Site', 'Foundation', 'Interior'], camera: { pos: v(5, 8, 7), target: v(0, 0.8, 0) } },
  ],
  quiz: [{ q: 'Why does a house need a foundation?', options: ['To look nice', 'To spread its weight onto the ground', 'To keep it warm', 'To hold the windows'], answer: 1, explain: 'A foundation spreads the weight so the house does not sink or crack.' }],
};

const build = (raw: unknown, name: string): Scene => {
  const r = parseScene(raw);
  if (r.ok === false) throw new Error(`built-in scene "${name}" is invalid: ${r.errors.join('; ')}`);
  if (r.warnings.length) throw new Error(`built-in scene "${name}" needed repairs: ${r.warnings.join('; ')}`);
  return r.scene;
};

export const BUILTIN_SCENES: Record<string, Scene> = {
  heart: build(heart, 'heart'), solar: build(solar, 'solar'), water: build(water, 'water'), house: build(building, 'house'),
};
export const BUILTIN_LIST: Array<{ id: string; title: string; topic: string }> = Object.entries(BUILTIN_SCENES).map(([id, s]) => ({ id, title: s.title, topic: s.topic }));
