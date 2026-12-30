import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { between, blocksView, continueFrom, CLEARING_SIZE, CLEARING_Z, cliff, END_Z, EYE, foreground, groundHeight, HOLLOW, inWall, inWater, LAKE, noise, OVERLOOK, PATH_LENGTH, pathGLSL, pathX, pick, POOLS, random, START_Z, STOPS, WALK_END, WALL, WATER_LEVEL, WATERFALL, withSeed } from './world.js';
import { makeSky, makeWater, night, shared } from './glow.js';
import * as flora from './flora.js';
import { drawAgain, drawOnce, Field, makeCard, simplify, solid } from './lod.js';
import { cliffWall, floatingRock, ledgeHeight, rockLook, FALLS, SIDE_FALLS, wallHeight, WALL_ANGLE } from './rocks.js';
import * as life from './life.js';
import { makeMoments } from './moments.js';

// ---------- Settings ----------
const GIANT_TREES = 150;
const VALLEY_TREES = 700;           // treetops below the overlook, at most
const OUTER_TREES = 420;            // far from the path on both sides
const GREAT_TREE_SIZE = 5;
const TREE_SEED = 101;               // another number grows another great tree
const FERNS = 2600;
const BROAD_PLANTS = 2100;
const GLOW_PLANTS = 1450;
const GRASS_TUFTS = 12500;
const ROCKS = 310;
const VINES = 1750;
const SEEDS = 260;
const PLANT_VIEW = 110, TREE_VIEW = 240;   // how far away things are still drawn
const EXPOSURE = 1.15;
const MOMENTS = !new URLSearchParams(location.search).has('calm');   // what happens when you linger at a landmark; ?calm turns it off
const TEAL = 0x18e0ff, GREEN = 0x3dffa0, VIOLET = 0x9a5cff, PINK = 0xff4fc0, BLUE = 0x3a7bff, ORANGE = 0xff7a3a;

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = EXPOSURE;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.08, 2000);

// ---------- Files ----------
const textures = new THREE.TextureLoader(), models = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// Downloads are DOWNLOADS of the loading screen's progress; building the scene is the rest.
const DOWNLOADS = 0.8, arrived = [];
async function download(name, tries = 3) {
  const mine = arrived.length;
  arrived.push(0);
  const count = part => { arrived[mine] = Math.max(arrived[mine], part); loading.show(arrived.reduce((a, b) => a + b) / arrived.length * DOWNLOADS, 'Gathering plants and stones…'); };
  for (;;) try {
    const answer = await fetch('assets/' + name);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    const size = +answer.headers.get('content-length') || 1e6, reader = answer.body.getReader(), parts = [];
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      count(Math.min((got += value.length) / size, 0.98));
    }
    count(1);
    return new Blob(parts);
  } catch (e) {
    if (!--tries) throw Object.assign(e, { download: true });
    await new Promise(r => setTimeout(r, 800));
  }
}
// Building keeps the page busy, so give the loading screen a chance to be drawn before each part.
async function building(part, message) {
  loading.show(DOWNLOADS + (1 - DOWNLOADS) * part, message);
  await new Promise(r => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 100); });     // hidden tabs get no animation frames
}
async function texture(name, color) {
  const url = URL.createObjectURL(await download(name)), t = await textures.loadAsync(url);
  URL.revokeObjectURL(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
async function surface(name) {
  const [map, normalMap] = await Promise.all([texture(`${name}-color.webp`, true), texture(`${name}-normal.webp`)]);
  return { map, normalMap };
}
const MODEL_NAMES = ['fern', 'calathea', 'anthurium', 'broadleaf', 'nettle', 'pachira', 'rocks', 'log', 'periwinkle', 'thicket', 'shrub', 'boulder', 'stump'];
const [soil, bark, stone, moss, ...loaded] = await Promise.all([
  surface('forrest_ground_01'), surface('tree_bark_03'), surface('cliff_side'), surface('forest_leaves_02'),
  ...MODEL_NAMES.map(n => download(n + '.glb').then(b => b.arrayBuffer()).then(b => models.parseAsync(b, '')).then(g => g.scene)),
]);

// Splits a model into its separate meshes, each centred on the ground, longest side = 1.
function variants(model) {
  const list = [];
  model.updateMatrixWorld(true);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const box = new THREE.Box3().setFromObject(mesh), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const s = 1 / Math.max(size.x, size.y, size.z);
    const fix = new THREE.Matrix4().makeScale(s, s, s)
      .multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z)).multiply(mesh.matrixWorld);
    list.push({ geometry: mesh.geometry, material: mesh.material, fix, name: mesh.name });
  });
  return list;
}
const kit = Object.fromEntries(MODEL_NAMES.map((n, i) => [n, variants(loaded[i])]));

// ---------- Light ----------
// Soft light from all sides: blue above, teal from the glowing ground.
{
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; void main() { vec3 d = normalize(vD);
      vec3 c = mix(vec3(0.03, 0.16, 0.17), vec3(0.09, 0.17, 0.36), smoothstep(-0.3, 0.6, d.y));
      c += vec3(0.7, 1.1, 1.9) * pow(max(dot(d, normalize(vec3(-0.40, 0.48, -1.0))), 0.0), 14.0);
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  drawOnce(() => { scene.environment = new THREE.PMREMGenerator(renderer).fromScene(room, 0.02).texture; });
  renderer.domElement.addEventListener('webglcontextrestored', () => { drawAgain(); renderer.shadowMap.needsUpdate = true; });
  scene.environmentIntensity = 1.6;
}
const moonlight = new THREE.DirectionalLight(0x9cc8ff, 1.7);
moonlight.castShadow = true;
moonlight.shadow.mapSize.set(2048, 2048);
Object.assign(moonlight.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 170 });
moonlight.shadow.normalBias = 0.06;
moonlight.shadow.bias = -0.0005;
renderer.shadowMap.autoUpdate = false;     // redrawn only when the view has moved on
scene.add(moonlight, moonlight.target);
const sky = makeSky();
scene.add(sky);

// ---------- Helpers ----------
const dummy = new THREE.Object3D();
const matrix = (x, y, z, size, turn = 0, tiltX = 0, tiltZ = 0) => {
  dummy.position.set(x, y, z);
  dummy.rotation.set(tiltX, turn, tiltZ, 'YXZ');
  Array.isArray(size) ? dummy.scale.set(...size) : dummy.scale.setScalar(size);
  dummy.updateMatrix();
  return dummy.matrix.clone();
};
const fields = [], far = [];            // far: big single things, only drawn within FAR_VIEW
const FAR_VIEW = 330;
// Copies of one shape made in code. steps: [until, share of triangles kept], nearest first.
function instanced(geometry, material, items, options = {}) {
  const { steps = [[9, 1], [22, 0.3], [0, 0.07]], ...rest } = options;
  const levels = steps.map(([until, keep]) => ({ until, material, geometry: keep === 1 ? geometry : typeof keep === 'number' ? simplify(geometry, keep) : keep }));
  if (items.length) fields.push(new Field(scene, levels, items, { reach: PLANT_VIEW, ...rest }));
}
// Copies of a loaded model: full, simplified, then a flat picture of it.
const cards = new Map();
// Pictures get their soft light from here: no sheen, and darker gaps between the leaves.
const softLight = `\n float gaps = 0.35 + 0.95 * noise3(vWorldP * 0.9); diffuseColor.rgb *= gaps; light += diffuseColor.rgb * vec3(0.10, 0.20, 0.24);`;
function levelsOf(part, look, reach, { near = 11, middle = 28, withTop = false } = {}) {
  let shape = solid(part.geometry, part.fix);
  if (shape.index.count > 45000) shape = simplify(shape, 0.15);     // some scans are far too detailed
  if (!cards.has(part)) cards.set(part, makeCard(renderer, shape, part.material.map, withTop));
  const card = cards.get(part);
  const flat = new THREE.MeshLambertMaterial({ map: card.map, alphaTest: 0.42, side: THREE.DoubleSide });
  // Shrunken pictures lose their thin parts, so the further away, the more generous the cut-out. The division avoids dark fringes.
  const uncut = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    diffuseColor.rgb /= max(diffuseColor.a, 0.02);
    vec2 texel = fwidth(vMapUv) * vec2(textureSize(map, 0));
    diffuseColor.a *= 1.0 + 0.22 * max(log2(max(texel.x, texel.y)), 0.0);`); };
  const material = night(part.material, { ...look, reach });
  return [{ geometry: shape, material, until: near }, { geometry: simplify(shape, 0.25), material, until: middle }, { geometry: card.geometry, material: night(flat, { ...look, veins: look.veins + softLight, reach, extra: uncut }), until: 0 }];
}
function scatter(parts, items, look, { reach = PLANT_VIEW, shadows = true, ...detail } = {}) {
  parts.forEach((part, k) => {
    const mine = items.filter((_, i) => i % parts.length === k);
    if (mine.length) fields.push(new Field(scene, levelsOf(part, look, reach, detail), mine, { reach, shadows }));
  });
}
const inClearing = (x, z, extra = 0) => Math.hypot(x, z - CLEARING_Z) < CLEARING_SIZE * 0.62 + extra;
// A spot beside the path; 'near' close to it, denser there than further away.
function spot(near, far, power = 1.8, low = false) {
  for (;;) {
    const z = between(END_Z - 60, 16), x = pathX(z) + (random() < 0.5 ? -1 : 1) * (near + random() ** power * (far - near));
    if (!inClearing(x, z) && !inWater(x, z, 0.3) && !inWall(x, z) && cliff(x, z) < 0.02 && (low || !foreground(x, z))) return [x, groundHeight(x, z), z];
  }
}
const color = (hex, power = 1) => new THREE.Color(hex).multiplyScalar(power);

// Glowing things light up the ground around them. This is worked out once, up front.
const lights = [];

// ---------- Giant trees ----------
await building(0.1, 'Growing the trees…');
// Moonlight shines through the leaves and catches their edges.
const canopyLook = { sway: 0.045, veins: `diffuseColor.rgb *= vec3(0.55, 0.85, 0.75);
  float through = pow(max(dot(normalize(vWorldP - cameraPosition), uMoon), 0.0), 3.0);
  diffuseColor.rgb *= 0.75;
  light = albedo * (vec3(0.015, 0.06, 0.09) + vec3(0.12, 0.34, 0.42) * through);` };
{
  const barkLook = night(new THREE.MeshStandardMaterial({ ...bark, roughness: 0.95, color: 0xb8aea6 }), {
    // Green moss low down and on one side, with tiny glowing dots and faint veins.
    veins: `
      float patches = noise3(vWorldP * 0.9) * 0.6 + noise3(vWorldP * 2.7) * 0.4;
      float mossy = smoothstep(0.42, 0.62, patches + 0.35 * exp(-max(vWorldP.y, 0.0) * 0.16) - 0.05);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.12, 0.045) * (0.5 + dot(albedo, vec3(2.2))), mossy * 0.85);
      vec3 cell = floor(vWorldP * 9.0), at = fract(vWorldP * 9.0) - 0.5;
      float dot1 = step(0.965, hash3(cell)) * smoothstep(0.42, 0.05, length(at));
      float vein = smoothstep(0.03, 0.0, abs(noise3(vWorldP * vec3(4.0, 0.8, 4.0)) - 0.5)) * smoothstep(0.45, 0.7, noise3(vWorldP * 0.35 + 7.0));
      light = vec3(0.10, 0.85, 1.0) * (dot1 * 1.3 * smoothstep(14.0, 2.0, vWorldP.y) + vein * 0.07);`,
  });
  const shapes = [[34, 5], [40, 6], [30, 4]].map(([height, roots]) => ({ trunk: flora.giantTrunk(height, roots), limbs: flora.branchSet(9, height * 0.8, 9) }));
  const placed = [], perShape = shapes.map(() => []), clumps = [], vines = [];
  for (let tries = 0; placed.length < GIANT_TREES && tries < 30000; tries++) {
    const z = between(END_Z - 120, 22), side = random() < 0.5 ? -1 : 1, size = between(0.75, 1.9);
    const x = pathX(z) + side * (size * 2.4 + 2.4 + random() ** 1.3 * 48);
    if (inClearing(x, z, 14) || blocksView(x, z) || placed.some(p => Math.hypot(p.x - x, p.z - z) < (p.size + size) * 2.6)) continue;
    if (z > -14 && Math.abs(x - pathX(z)) < size * 3 + 5) continue;      // nothing right in front of the start
    // Keep the view to the planet and the mountains open near the end.
    if (z < END_Z + 15 && Math.abs(x) < 24 + (END_Z + 15 - z) * 0.55) continue;
    plant(x, z, size);
  }
  continueFrom(1592533964);           // the layout after this was tuned for this point of the sequence
  function plant(x, z, size) {
    placed.push({ x, z, size });
    const k = placed.length % shapes.length, m = matrix(x, groundHeight(x, z) - 0.2, z, [size, between(0.8, 1.1), size], random() * 6.28);
    perShape[k].push({ m });
    const v = new THREE.Vector3();
    for (const end of shapes[k].limbs.ends) {
      v.copy(end).applyMatrix4(m);
      for (let i = 0; i < 5; i++) clumps.push({ m: matrix(v.x + between(-3, 3), v.y + between(-1.5, 1.2), v.z + between(-3, 3), between(4, 7.5), random() * 6.28, between(-0.5, 0.5), between(-0.5, 0.5)) });
      if (vines.length < VINES) for (let i = 0; i < 2; i++) {
        const length = between(4, Math.max(5, v.y * 0.75));
        vines.push({ m: matrix(v.x + between(-2, 2), v.y, v.z + between(-2, 2), length, random() * 6.28), glow: color(pick([TEAL, TEAL, VIOLET, GREEN]), between(0.25, 0.9)) });
      }
    }
  }
  // Forest and vines along the top of the waterfall's cliffs.
  const spin = Math.atan2(WATERFALL.dir[1], WATERFALL.dir[0]);
  for (let i = 0; i < 330; i++) {
    const angle = between(-1, 1) * WALL_ANGLE * 0.85, r = WALL.r + between(3.5, 15), h = wallHeight(angle);
    if (h < 7 || FALLS.some(([a, w]) => Math.abs(angle - a) < w / WALL.r * 0.5 + 0.09 && r < WALL.r + 10)) continue;
    clumps.push({ m: matrix(WALL.x + Math.cos(spin + angle) * r, h + between(-0.5, 3.5), WALL.z + Math.sin(spin + angle) * r, between(3, 7), random() * 6.28, between(-0.5, 0.5), between(-0.5, 0.5)) });
    if (i % 3 === 0 && !FALLS.some(([a, w]) => Math.abs(angle - a) < w / WALL.r * 0.5 + 0.05)) vines.push({ m: matrix(WALL.x + Math.cos(spin + angle) * (WALL.r + 1), h - 0.3, WALL.z + Math.sin(spin + angle) * (WALL.r + 1), between(5, h * 0.6), random() * 6.28), glow: color(pick([TEAL, TEAL, GREEN, BLUE]), between(0.4, 1)) });
  }
  for (let i = 0; i < 260; i++) {       // bushes climb the lower ends of the cliffs
    const angle = (random() < 0.5 ? -1 : 1) * between(1.22, WALL_ANGLE), r = WALL.r + between(-1.5, 16), h = wallHeight(angle);
    const y = r < WALL.r + 3 ? between(0, h) : r < WALL.r + 10 ? h : h * (1 - ((r - WALL.r - 10) / 7) ** 1.4);
    clumps.push({ m: matrix(WALL.x + Math.cos(spin + angle) * r, Math.max(y, 0) + 0.2, WALL.z + Math.sin(spin + angle) * r, between(2, 5), random() * 6.28, between(-0.6, 0.6), between(-0.6, 0.6)) });
  }
  const treeSteps = { reach: TREE_VIEW, steps: [[24, 1], [70, 0.3], [0, 0.08]] };
  shapes.forEach((shape, k) => { instanced(shape.trunk, barkLook, perShape[k], treeSteps); instanced(shape.limbs.geometry, barkLook, perShape[k], treeSteps); });
  // Leaves: clusters from a real plant, enlarged to fill the canopy.
  const leaves = kit.pachira.filter(p => /leaves/.test(p.name + p.material.name));
  leaves.forEach(p => { p.material = p.material.clone(); p.material.side = THREE.DoubleSide; });
  scatter(leaves.slice(0, 2), clumps, canopyLook, { reach: TREE_VIEW, shadows: false, near: 2.6, middle: 6.5, withTop: true });
  instanced(flora.hangingVine(), night(new THREE.MeshStandardMaterial({ color: 0x0c1f1c, roughness: 0.8 }), {
    sway: 0.012, reach: 150,
    veins: 'light = vGlow * (0.25 + 0.9 * pow(0.5 + 0.5 * sin(vLocal.y * 38.0 + uTime * 0.9), 5.0)) * smoothstep(0.0, -0.3, vLocal.y);',
  }), vines, { shadows: false, reach: 150, absolute: true, steps: [[22, 1], [55, 0.3], [0, 0.08]] });
}

// ---------- Undergrowth: scanned plants with glowing veins and edges ----------
{
  const leafGlow = (power) => `
    float bright = max(dot(albedo, vec3(0.33)), 0.0);
    vec3 at = fract(vWorldP * 32.0) - 0.5;
    float spots = step(0.93, hash3(floor(vWorldP * 32.0))) * smoothstep(0.45, 0.1, length(at));
    float wave = smoothstep(0.45, 0.8, noise3(vWorldP * 0.5 + vec3(0.0, 0.0, uTime * 0.05)));
    diffuseColor.rgb *= vec3(0.55, 0.9, 0.85);
    light = vGlow * (pow(bright, 1.2) * 3.4 * (0.45 + wave) + spots * 0.5 * wave) * ${power.toFixed(2)};`;
  const plants = (count, near, far, min, max, colors) => Array.from({ length: count }, () => {
    const [x, y, z] = spot(near, far), size = between(min, max);
    return { m: matrix(x, y - size * 0.03, z, size, random() * 6.28, between(-0.12, 0.12), between(-0.12, 0.12)), glow: color(pick(colors), between(0.3, 1.1)) };
  });
  for (const list of Object.values(kit)) for (const p of list) if (p.material.alphaTest || p.material.transparent) { p.material.side = THREE.DoubleSide; p.material.transparent = false; p.material.depthWrite = true; p.material.alphaTest = 0.4; p.material.alphaToCoverage = true; }
  scatter(kit.fern, plants(FERNS, 1.5, 26, 0.8, 2.6, [TEAL, GREEN, BLUE]), { sway: 0.09, veins: leafGlow(1) });
  scatter(kit.calathea, plants(BROAD_PLANTS * 0.35, 1.5, 18, 0.6, 1.7, [VIOLET, TEAL, PINK]), { sway: 0.09, veins: leafGlow(1.3) });
  scatter(kit.anthurium, plants(BROAD_PLANTS * 0.25, 2, 20, 0.9, 2.4, [TEAL, BLUE]), { sway: 0.09, veins: leafGlow(1.1) });
  scatter(kit.broadleaf, plants(BROAD_PLANTS * 0.25, 1.4, 14, 0.4, 1.1, [GREEN, VIOLET]), { sway: 0.09, veins: leafGlow(1.1) });
  scatter(kit.periwinkle, plants(900, 1.5, 15, 0.7, 1.5, [PINK, VIOLET, VIOLET, BLUE]), { sway: 0.11, veins: leafGlow(1.5) });
  scatter(kit.thicket, plants(520, 3, 26, 1, 2.6, [GREEN, TEAL]), { sway: 0.10, veins: leafGlow(0.8) });
  scatter(kit.shrub, plants(420, 4.5, 28, 1.8, 4, [TEAL, BLUE, GREEN]), { sway: 0.07, veins: leafGlow(0.7) });
  scatter(kit.nettle, plants(BROAD_PLANTS * 0.15, 2, 16, 0.7, 1.6, [PINK, TEAL]), { sway: 0.12, veins: leafGlow(1) });
}

// ---------- Rocks and a fallen log ----------
{
  const items = Array.from({ length: ROCKS }, () => {
    const [x, y, z] = spot(2, 28, 1.3), size = between(0.5, 3.4);
    return { m: matrix(x + Math.sign(x - pathX(z)) * size * 0.4, y - size * 0.12, z, size, random() * 6.28, between(-0.2, 0.2), between(-0.2, 0.2)) };
  });
  const boulders = Array.from({ length: 60 }, () => {
    const [x, y, z] = spot(5, 26, 1.2), size = between(1.6, 5);
    return { m: matrix(x + Math.sign(x - pathX(z)) * size * 0.4, y - size * 0.10, z, size, random() * 6.28, between(-0.15, 0.15), between(-0.15, 0.15)) };
  });
  const stumps = Array.from({ length: 34 }, () => {
    const [x, y, z] = spot(3.2, 16, 1.3), size = between(1.8, 3.6);
    return { m: matrix(x + Math.sign(x - pathX(z)) * size * 0.4, y - size * 0.06, z, size, random() * 6.28) };
  });
  for (let i = 0; i < 46; i++) {       // boulders at the foot of the waterfall
    const a = Math.atan2(WATERFALL.dir[1], WATERFALL.dir[0]) + (random() < 0.5 ? -1 : 1) * between(0.62, 1.75), r = WALL.r + between(-3.5, 0.5), size = between(1.6, 5.5);
    boulders.push({ m: matrix(WALL.x + Math.cos(a) * r, WATER_LEVEL - size * 0.22, WALL.z + Math.sin(a) * r, size, random() * 6.28, between(-0.3, 0.3), between(-0.3, 0.3)) });
  }
  const mossGlow = `diffuseColor.rgb = mix(albedo * vec3(0.5, 0.6, 0.62), vec3(0.04, 0.12, 0.05), smoothstep(0.4, 0.7, noise3(vWorldP * 2.0)));
    vec3 at = fract(vWorldP * 16.0) - 0.5; light = vec3(0.1, 0.8, 0.75) * step(0.985, hash3(floor(vWorldP * 16.0))) * smoothstep(0.35, 0.05, length(at));`;
  scatter(kit.rocks, items, { veins: mossGlow });
  scatter(kit.boulder, boulders, { veins: mossGlow });
  scatter(kit.stump, stumps, { veins: mossGlow });
  scatter(kit.log, [[-5.5, -34, 7, 0.7], [6.5, -110, 8, 2.2], [-6, -232, 6, 1.2], [6, -318, 7, 0.9], [-6, -440, 7, 2.0]].map(([dx, z, size, turn]) => {
    const x = pathX(z) + dx;
    return { m: matrix(x, groundHeight(x, z) - 0.25, z, size, turn) };
  }), { veins: mossGlow });
}

// ---------- Glowing plants ----------
{
  const look = (base, power, more = {}) => night(new THREE.MeshStandardMaterial({ color: base, roughness: 0.5, side: THREE.DoubleSide, vertexColors: true }), {
    sway: 0.06, reach: PLANT_VIEW, ...more,
    // Skin like a living thing: soft blotches, fine fibres and pores that appear as you get close, light through thin edges.
    veins: `float close = smoothstep(16.0, 3.0, distance(vWorldP, cameraPosition));
      vec3 bent = vLocal * 13.0 + noise3(vLocal * 6.0) * 2.5;
      float skin = noise3(bent) * 0.55 + noise3(bent * 2.7 + 4.0) * 0.45;
      float fibre = 0.5, pores = 0.0;
      if (close > 0.01) {
        fibre = mix(0.5, noise3(vLocal * vec3(95.0, 30.0, 95.0)) * 0.6 + noise3(vLocal * 210.0) * 0.4, close);
        vec3 cell = vLocal * 60.0, at = fract(cell) - 0.5; pores = step(0.80, hash3(floor(cell))) * smoothstep(0.42, 0.12, length(at)) * close;
        normal = normalize(normal + (vec3(noise3(vLocal * 70.0), noise3(vLocal * 70.0 + 9.0), noise3(vLocal * 70.0 + 21.0)) - 0.5) * 0.5 * close);
      }
      float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5), s = clamp(vColor.r, 0.0, 1.0);
      float g = s * (0.30 + 0.75 * skin * skin + 0.30 * skin) * (0.72 + 0.56 * fibre) + pores * (0.15 + 0.5 * s) + rim * (0.10 + 0.30 * s);
      diffuseColor.rgb = vec3(${new THREE.Color(base).toArray().map(v => v.toFixed(3))}) * (0.5 + 1.0 * skin) * (0.6 + 0.8 * fibre) + vGlow * 0.05;
      light = mix(vGlow, vec3(1.0), pow(clamp(g, 0.0, 1.0), 5.0) * 0.4) * g * ${power.toFixed(2)};`,
  });
  const kinds = [
    { shape: flora.mushroomCluster(), look: look(0x24343c, 1.35), share: 0.42, size: [0.7, 2], colors: [TEAL, TEAL, BLUE, VIOLET], near: 1.5, reach: 2.6 },
    { shape: flora.spiralPlant(), look: look(0x3a1826, 1.0, { curl: true }), share: 0.24, size: [0.5, 1.2], colors: [PINK, ORANGE, VIOLET], near: 2.4, reach: 3.2 },
    { shape: flora.lanternPlant(), look: look(0x1a3a2c, 1.35), share: 0.34, size: [0.55, 1.15], colors: [GREEN, TEAL, PINK, VIOLET], near: 2.6, reach: 2.8 },
  ];
  for (const kind of kinds) {
    const items = [];
    for (let i = 0; i < GLOW_PLANTS * kind.share; i++) {
      // They grow in groups.
      let [x, y, z] = spot(kind.near, 24, 1.5);
      const c = pick(kind.colors), group = Math.floor(between(1, 5));
      for (let k = 0; k < group; k++) {
        const size = between(...kind.size), px = x + (k ? between(-1.6, 1.6) : 0), pz = z + (k ? between(-1.6, 1.6) : 0);
        if (Math.abs(px - pathX(pz)) < kind.near * 0.8 || inWater(px, pz) || inWall(px, pz) || cliff(px, pz) > 0.02 || foreground(px, pz)) continue;
        items.push({ m: matrix(px, groundHeight(px, pz) - 0.02, pz, size, random() * 6.28, between(-0.1, 0.1), between(-0.1, 0.1)), glow: color(c, between(0.7, 1.2)) });
        lights.push({ x: px, z: pz, reach: kind.reach * size, c: color(c, 0.42) });
      }
    }
    for (const pool of POOLS) for (let i = 0; i < 16; i++) {      // a ring around the water
      const a = random() * 6.28, r = pool.r + between(0.6, 3), px = pool.x + Math.cos(a) * r, pz = pool.z + Math.sin(a) * r, size = between(...kind.size), c = pick(kind.colors);
      if (Math.abs(px - pathX(pz)) < kind.near || inWall(px, pz) || foreground(px, pz)) continue;
      items.push({ m: matrix(px, groundHeight(px, pz) - 0.02, pz, size, random() * 6.28), glow: color(c, between(0.7, 1.2)) });
      lights.push({ x: px, z: pz, reach: kind.reach * size, c: color(c, 0.42) });
    }
    instanced(kind.shape, kind.look, items);
  }
  // Giant mushrooms that lean over the path. They stand far enough apart for their wide caps.
  let giants = [];
  for (let i = 0; i < 22; i++) {
    const big = i < 14, side = i % 2 ? 1 : -1, z = HOLLOW.z - 8 - (big ? i * 4.8 : between(0, 36)) + between(-0.8, 0.8);
    const size = big ? between(7.5, 12) : between(2.2, 4), x = pathX(z) + side * (big ? between(4.2, 6.5) : between(4, 9)), c = pick([TEAL, VIOLET, BLUE, TEAL, PINK]);
    const giant = { x, z, size, side, turn: (side > 0 ? Math.PI : 0) + between(-0.4, 0.4), glow: color(c, between(0.7, 1)), c };
    if (i < 9 || !big) giants.push(giant);
  }
  giants = flora.spreadGiants(giants, g => {       // beside the path, and clear of the giant trees
    g.z = THREE.MathUtils.clamp(g.z, HOLLOW.z - 50, HOLLOW.z - 5);
    g.x = pathX(g.z) + g.side * THREE.MathUtils.clamp((g.x - pathX(g.z)) * g.side, 4.2, 10.5);
  });
  for (const { x, z, size, side, c } of giants) lights.push({ x: x - side * size * 0.2, z, reach: size * 0.75, c: color(c, 0.32) });
  const stand = (list, sink) => list.map(({ x, z, size, turn, glow }) => ({ m: matrix(x, groundHeight(x, z) - sink, z, size, turn), glow }));
  instanced(flora.giantMushroom(), look(0x24343c, 0.75, { sway: 0.012, reach: 180 }), stand(giants, 0.1), { reach: 180, steps: [[4, 1], [10, 0.35], [0, 0.1]] });
  // Even bigger ones light up the valley below the overlook.
  let valley = [];
  for (let i = 0; i < 110; i++) {
    const a = between(-0.75, 0.6), d = between(62, 140), [dx, dz] = OVERLOOK.dir, size = between(8, 17), c = pick([TEAL, TEAL, BLUE, VIOLET, PINK]);
    const x = OVERLOOK.x + (dx * Math.cos(a) - dz * Math.sin(a)) * d, z = OVERLOOK.z + (dx * Math.sin(a) + dz * Math.cos(a)) * d;
    if (cliff(x, z) < 0.95) continue;
    valley.push({ x, z, size, turn: random() * 6.28, glow: color(c, between(1.2, 2.2)), c });
  }
  valley = flora.spreadGiants(valley).filter(g => cliff(g.x, g.z) >= 0.95 && Math.hypot(g.x - LAKE.x, g.z - LAKE.z) > LAKE.r + 2 && Math.hypot(g.x - OVERLOOK.x, g.z - OVERLOOK.z) > 84);
  // Only a few, far apart: the valley belongs to the trees.
  valley = valley.sort((a, b) => b.size - a.size).reduce((few, g) => few.length < 7 && few.every(o => Math.hypot(o.x - g.x, o.z - g.z) > 32) ? [...few, g] : few, []);
  for (const { x, z, size, c } of valley) lights.push({ x, z, reach: size * 1.1, c: color(c, 1.2) });
  instanced(flora.giantMushroom(0.6), look(0x24343c, 0.9, { sway: 0.006, reach: 180 }), stand(valley, 0.3), { reach: 180, shadows: false, steps: [[3, 1], [0, 0.3]] });
  withSeed(77, () => valleyForest(valley));
  withSeed(78, outerWoods);
  lights.push({ x: LAKE.x, z: LAKE.z, reach: LAKE.r + 16, c: color(TEAL, 0.8) });
  lights.push({ ...POOLS[1], reach: 34, c: color(BLUE, 0.6) });      // the waterfall lights its surroundings
  const pads = [];
  for (let i = 0; i < 26; i++) {
    const { x, z, r } = POOLS[0], a = random() * 6.28, d = Math.sqrt(between(0.45, 0.85)) * r;
    pads.push({ m: matrix(x + Math.cos(a) * d, WATER_LEVEL + 0.02, z + Math.sin(a) * d, between(0.25, 0.75), random() * 6.28), glow: color(pick([GREEN, TEAL, PINK]), between(0.5, 0.9)) });
  }
  instanced(flora.lilyPad(), look(0x14382c, 1.1), pads, { shadows: false, steps: [[0, 1]] });
  const grass = Array.from({ length: GRASS_TUFTS }, () => {
    const [x, y, z] = spot(0.9, 24, 1.6, true);
    return { m: matrix(x, y - 0.01, z, between(0.8, 1.7), random() * 6.28), glow: color(noise(x * 0.1, z * 0.1, 3) > 0.15 ? VIOLET : noise(x * 0.07, z * 0.07, 9) > 0 ? TEAL : GREEN, between(0.3, 0.9)) };
  });
  // The clearing is a soft meadow.
  for (let i = 0; i < 5000; i++) {
    const a = random() * 6.28, r = Math.sqrt(random()) * CLEARING_SIZE * 0.7 , x = Math.cos(a) * r, z = CLEARING_Z + Math.sin(a) * r;
    if (r > 14 && Math.abs(x) > 0.9) grass.push({ m: matrix(x, groundHeight(x, z), z, between(0.7, 1.5), random() * 6.28), glow: color(pick([VIOLET, PINK, BLUE]), between(0.4, 1)) });
  }
  instanced(flora.glowGrass(64, 0.006), look(0x1c4a3a, 1.5, { sway: 0.28, reach: 85 }), grass, { shadows: false, reach: 85, steps: [[7, 1], [20, flora.glowGrass(26, 0.013)], [0, flora.glowGrass(9, 0.03)]] });
}

// ---------- The forest in the valley, seen from above ----------
// Only treetops: domes of small leaf clusters, so they look far away and there can be many. Some glow.
function valleyForest(mushrooms) {
  const crowns = [], clusters = [];
  for (let tries = 0; crowns.length < VALLEY_TREES && tries < 26000; tries++) {
    const left = 12 + 118 * random(), z = OVERLOOK.z + between(-215, 14), x = pathX(z) - left, s = random() < 0.2 ? between(8, 11) : between(4.5, 8), depth = cliff(x, z);
    // Down the slopes, and on over the high ground behind, clear of the path and the great tree.
    if (depth < 0.12 && (left < 30 || z > OVERLOOK.z || inClearing(x, z, 28)) || Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + s * 0.35 && groundHeight(x, z) < LAKE.y + 2) continue;
    if (crowns.some(c => Math.hypot(c.x - x, c.z - z) < (c.s + s) * (depth > 0.02 && depth < 0.98 ? 0.3 : 0.52)) || mushrooms.some(g => Math.hypot(g.x - x, g.z - z) < g.size * 0.36 + s * 0.8)) continue;
    // Low enough to look over: lowest between the overlook and the lake.
    const dx = x - OVERLOOK.x, dz = z - OVERLOOK.z, d = Math.hypot(dx, dz), lx = LAKE.x - OVERLOOK.x, lz = LAKE.z - OVERLOOK.z;
    const off = Math.acos(THREE.MathUtils.clamp((dx * lx + dz * lz) / (d * Math.hypot(lx, lz)), -1, 1)), ground = groundHeight(x, z);
    let roof = -d * THREE.MathUtils.lerp(0.44, 0.24 + 0.4 * (1 - THREE.MathUtils.smoothstep(d, 25, 60)), THREE.MathUtils.smoothstep(off, 0.3, 0.6)) - 1;
    for (const g of mushrooms) if (Math.hypot(g.x - x, g.z - z) < g.size * 0.5 + s + 5) roof = Math.min(roof, groundHeight(g.x, g.z) + g.size * 0.8);     // their caps stand clear
    const tall = depth < 0.95 ? between(3, 8) : between(9, 20) + s * 0.6 + 5 * noise(x * 0.04, z * 0.04, 2);
    crowns.push({ x, z, s, y: Math.max(Math.min(ground + tall, roof - s * 0.6), ground + (depth < 0.95 ? s * 0.3 : 0.5)) });
  }
  treetops(crowns, 0.85);
}
// More woods beyond the giant trees on both sides, so there is always forest behind the forest.
function outerWoods() {
  const crowns = [];
  for (let tries = 0; crowns.length < OUTER_TREES && tries < 20000; tries++) {
    const z = between(END_Z - 130, START_Z + 5), side = random() < 0.5 ? -1 : 1, x = pathX(z) + side * between(46, 122), s = between(5, 9);
    if (cliff(x, z) > 0.01 || inWall(x, z, 6) || inClearing(x, z, 42) || blocksView(x, z)) continue;
    if (z < END_Z + 15 && Math.abs(x) < 24 + (END_Z + 15 - z) * 0.55 || crowns.some(c => Math.hypot(c.x - x, c.z - z) < (c.s + s) * 0.62)) continue;
    crowns.push({ x, z, s, y: groundHeight(x, z) + s * between(1.5, 2.3) });
  }
  // Trunks below them, and bushes round their feet.
  const trunk = new THREE.CylinderGeometry(0.55, 1, 1, 9, 6).translate(0, 0.5, 0), at = trunk.attributes.position;
  for (let i = 0; i < at.count; i++) { const flare = 1 + 1.1 * (1 - at.getY(i)) ** 6; at.setX(i, at.getX(i) * flare); at.setZ(i, at.getZ(i) * flare); }
  trunk.computeVertexNormals();
  instanced(trunk, night(new THREE.MeshStandardMaterial({ map: bark.map, roughness: 1, color: 0x7f8a80 }), { reach: TREE_VIEW, veins: 'light = albedo * vec3(0.05, 0.12, 0.13);' }),
    crowns.map(({ x, y, z, s }) => ({ m: matrix(x, groundHeight(x, z) - 0.4, z, [s * 0.16, y - groundHeight(x, z) + s, s * 0.16], random() * 6.28, between(-0.05, 0.05), between(-0.05, 0.05)) })), { reach: TREE_VIEW, shadows: false, steps: [[0, 1]] });
  const bushes = crowns.flatMap(({ x, z }) => [0, 1].map(() => {
    const px = x + between(-7, 7), pz = z + between(-7, 7), s = between(2.2, 4.2);
    return { x: px, z: pz, s, y: groundHeight(px, pz) + s * 0.2 };
  })).filter(b => cliff(b.x, b.z) < 0.01 && !blocksView(b.x, b.z));
  treetops(crowns, 1.9);
  treetops(bushes, 0.8);
}
// Trees as domes of leaf clusters. tall: height of a dome compared to its width.
function treetops(crowns, tall) {
  const clusters = [];
  for (const { x, y, z, s } of crowns) {
    const shining = random() < 0.09, glow = color(pick([TEAL, TEAL, GREEN, VIOLET]), shining ? between(0.5, 1) : 0.03), count = Math.round(10 + s * 2);
    for (let i = 0; i < count; i++) {
      const up = 1 - (i + 0.5) / count * 1.25, r = Math.sqrt(Math.max(0, 1 - up * up)) * s * between(0.75, 1), a = i * 2.39996 + s * 9;
      clusters.push({ m: matrix(x + Math.cos(a) * r, y + up * s * tall + between(-0.3, 0.3), z + Math.sin(a) * r, s * between(0.42, 0.62), random() * 6.28, between(-0.4, 0.4), between(-0.4, 0.4)), glow });
    }
  }
  const leaves = kit.pachira.filter(p => /leaves/.test(p.name + p.material.name)).slice(0, 2).map(p => ({ ...p, material: p.material.clone() }));
  scatter(leaves, clusters, { sway: 0.02, veins: canopyLook.veins + `
    float tops = clamp(vLocal.y, 0.0, 1.0);
    light += diffuseColor.rgb * vec3(1.3, 2.3, 2.5) * (0.10 + 0.90 * tops) + vGlow * (0.12 + dot(albedo, vec3(3.0))) * (0.25 + 0.75 * tops);` },
    { reach: TREE_VIEW, shadows: false, near: 3, middle: 12, withTop: true });
}

// ---------- The great tree ----------
await building(0.55, 'Hanging lights in the great tree…');
let blossom;
{
  const y = groundHeight(0, CLEARING_Z), { wood, strands, blossoms } = withSeed(TREE_SEED, () => flora.greatTree(GREAT_TREE_SIZE));
  const tree = new THREE.Mesh(wood, night(new THREE.MeshStandardMaterial({ ...bark, roughness: 0.9, color: 0xd8ccd6 }), {
    // Light runs up inside the wood along its grain, and the curtain of tendrils shines on it from outside.
    veins: `vec2 grain = vMapUv * vec2(0.9, 0.22);
      float wander = noise3(vec3(grain * vec2(1.0, 2.0), 3.0)) * 0.7;
      float line = abs(fract(grain.x + wander) - 0.5), vein = smoothstep(0.055, 0.0, line) * smoothstep(0.35, 0.65, noise3(vec3(grain * vec2(1.5, 1.2), 8.0)));
      float flow = 0.25 + 1.3 * pow(0.5 + 0.5 * sin(vMapUv.y * 0.55 - uTime * 1.6 + wander * 4.0), 5.0);
      float ring = 1.0 - abs(dot(normal, normalize(vViewPosition)));
      diffuseColor.rgb *= 0.75;
      light = vec3(0.80, 0.40, 1.0) * vein * flow + albedo * vec3(1.15, 0.50, 1.35) * (0.45 + 1.1 * ring * ring) * smoothstep(-2.0, 12.0, vWorldP.y + 4.0);`,
  }));
  tree.castShadow = tree.receiveShadow = true;
  tree.position.set(0, y, CLEARING_Z);
  const curtain = flora.makeStrands(strands, 0x5f37e6, 0xe68acf);
  blossom = flora.makeBlossoms(blossoms, 0xffb0f0, 0x7a48ff);
  curtain.position.copy(tree.position);
  blossom.mesh.position.copy(tree.position);
  blossom.mesh.renderOrder = curtain.renderOrder = 62;
  scene.add(tree, curtain, blossom.mesh);
  far.push(tree, curtain, blossom.mesh);
  lights.push({ x: 0, z: CLEARING_Z, reach: 19 * GREAT_TREE_SIZE, c: color(0xb070ff, 0.55) });
}

// ---------- Ground ----------
{
  const g = new THREE.PlaneGeometry(260, 670, 300, 850).rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv, glow = new Float32Array(p.count * 3);
  const cells = new Map(), key = (x, z) => `${Math.floor(x / 5)},${Math.floor(z / 5)}`;
  for (const l of lights) for (let x = l.x - l.reach; x < l.x + l.reach + 5; x += 5) for (let z = l.z - l.reach; z < l.z + l.reach + 5; z += 5) {
    const k = key(x, z);
    cells.has(k) ? cells.get(k).add(l) : cells.set(k, new Set([l]));
  }
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 130, z = p.getZ(i) - 305, x = Math.sign(u) * Math.abs(u) ** 1.8 * 130 + pathX(z);
    p.setXYZ(i, x, groundHeight(x, z), z);
    uv.setXY(i, x / 3.4, z / 3.4);
    const drop = cliff(x, z), lit = drop > 0.02 && drop < 0.98 ? 0.15 : 1;      // no smears of light down the cliff
    for (const l of cells.get(key(x, z)) ?? []) {
      const f = Math.max(0, 1 - Math.hypot(x - l.x, z - l.z) / l.reach) ** 2 * lit;
      glow[i * 3] += l.c.r * f; glow[i * 3 + 1] += l.c.g * f; glow[i * 3 + 2] += l.c.b * f;
    }
  }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(glow, 3));
  const material = night(new THREE.MeshStandardMaterial({ ...soil, roughness: 0.9, vertexColors: true }), {
    // vColor carries the light from plants, so it is added as glow instead of tinting the soil.
    veins: `
      vec3 soil = texture2D(map, vMapUv).rgb * 0.65 + texture2D(map, vMapUv * 0.21).rgb * 0.35;
      diffuseColor.rgb = soil * vec3(0.45, 0.62, 0.6);
      float path = 1.0 - smoothstep(0.5, 1.5, abs(vWorldP.x - pathAt(vWorldP.z)) + noise3(vWorldP * 1.7) * 0.9 - 0.4);
      float threads = smoothstep(0.045, 0.0, abs(noise3(vWorldP * 2.3) - 0.5)) + 0.7 * smoothstep(0.04, 0.0, abs(noise3(vWorldP * 5.1 + 3.0) - 0.5));
      light = soil * min(vColor.rgb, vec3(2.0)) * 2.6 + vec3(0.06, 0.75, 0.85) * path * (threads * 0.42 + soil.g * 0.35);
      // Rings of light spread through the meadow from the great tree.
      float home = distance(vWorldP.xz, vec2(0.0, ${CLEARING_Z.toFixed(1)}));
      light += vec3(0.55, 0.25, 0.85) * (threads * 0.8 + soil.g * 0.7) * pow(0.5 + 0.5 * sin(home * 0.28 - uTime * 1.1), 8.0) * smoothstep(62.0, 15.0, home);
      // The ground lights up where you walk and where you point, in spreading rings.
      float step1 = distance(vWorldP.xz, uWalker.xz), hand = distance(vWorldP.xz, uHand.xz);
      light += vec3(0.05, 0.60, 0.75) * (threads + soil.g * 0.6) * (0.55 * smoothstep(5.5, 0.5, step1) + smoothstep(2.4, 0.0, hand) * (1.0 + 0.5 * sin(hand * 7.0 - uTime * 5.0)));`,
    extra: shader => {
      shader.fragmentShader = 'uniform vec3 uWalker, uHand;\n' + pathGLSL + shader.fragmentShader;
    },
  });
  // Cut into strips, so what is behind you is skipped.
  const columns = 300, rows = 850, strip = 50;
  for (let from = 0; from < rows; from += strip) {
    const piece = new THREE.BufferGeometry();
    Object.assign(piece.attributes, g.attributes);
    piece.setIndex(new THREE.BufferAttribute(g.index.array.slice(from * columns * 6, (from + strip) * columns * 6), 1));
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = from * (columns + 1); i < (from + strip + 1) * (columns + 1); i += 3) box.expandByPoint(v.fromBufferAttribute(p, i));
    piece.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(piece, material);
    mesh.receiveShadow = true;
    mesh.renderOrder = 4;
    scene.add(mesh);
  }
}

// ---------- Floating mountains ----------
const mountains = [];
{
  const rock = rockLook(stone, moss, { tile: 9 }), leaf = kit.pachira.filter(p => /leaves/.test(p.name + p.material.name))[0];
  const [, bushy, flat] = levelsOf(leaf, canopyLook, 0, { withTop: true });
  const sunlit = { veins: canopyLook.veins + softLight + ' light += diffuseColor.rgb * vec3(0.45, 0.70, 0.70) * (0.35 + 0.65 * clamp(vLocal.y, 0.0, 1.0));' };
  flat.material = night(flat.material.clone(), { ...sunlit, extra: flat.material.userData.extra });
  bushy.material = night(bushy.material.clone(), sunlit);
  function makeIsland(x, y, z, size, tall, { falls = 0, near = false } = {}) {
    const seed = random() * 50, { geometry, edge, top } = floatingRock(size, tall, seed, near ? 1 : 0.75);
    const island = new THREE.Group(), greens = [];
    island.add(new THREE.Mesh(geometry, rock));
    for (let i = 0; i < 230; i++) {                   // forest on top, thick at the rim and spilling over it
      const a = random() * 6.28, spill = i % 3 === 0, r = spill ? between(0.93, 1.04) : Math.sqrt(random()) * 0.95, k = r * edge(a), px = Math.cos(a) * k, pz = Math.sin(a) * k;
      const s = size * between(0.09, 0.22) * (spill ? 0.8 : 1);
      greens.push({ m: matrix(px * size, top(px, pz) * size - s * (spill ? 0.75 : 0.15) + (spill ? 0 : random() ** 3 * size * 0.10), pz * size, s, random() * 6.28, between(-0.4, 0.4), between(-0.4, 0.4)) });
    }
    const { geometry: shape, material } = near ? bushy : flat, g = new THREE.BufferGeometry();
    g.index = shape.index;
    Object.assign(g.attributes, shape.attributes);
    g.setAttribute('glow', new THREE.InstancedBufferAttribute(new Float32Array(greens.length * 3).fill(1), 3));
    const wood = new THREE.InstancedMesh(g, material, greens.length);
    greens.forEach((item, i) => wood.setMatrixAt(i, item.m));
    island.add(wood);
    // Glowing vines all round the rim.
    const hang = Array.from({ length: 70 }, () => { const a = random() * 6.28, r = edge(a) * between(0.97, 1.03) * size; return [Math.cos(a) * r, -size * 0.03, Math.sin(a) * r, between(0.15, 0.75) * size * tall]; });
    const parts = [island, flora.makeStrands(hang, 0x1c6cff, 0x40e8ff)];
    // Rivers that pour over the edge and turn to mist on the way down.
    for (let i = 0; i < falls; i++) {
      const a = Math.atan2(viewer.z - z, viewer.x - x) + (i - (falls - 1) / 2) * 0.75 + between(-0.2, 0.2), k = edge(a), out = [Math.cos(a), Math.sin(a)];
      const from = new THREE.Vector3(out[0] * k * size * 0.97, top(out[0] * k, out[1] * k) * size + 0.25, out[1] * k * size * 0.97);
      parts.push(flora.makeFall({ from, out, leap: size * 0.14, drop: size * tall * between(1.3, 1.9), width: size * between(0.13, 0.24), wisp: true }));
    }
    for (const part of parts) { part.position.set(x, y, z); scene.add(part); far.push(part); }
    mountains.push({ parts, y, phase: random() * 6.28 });
  }
  // Behind the great tree.
  let viewer = { x: 0, z: END_Z };
  for (const [x, y, dz, size, tall, falls] of [[-122, 66, 165, 30, 1.7, 2], [98, 78, 190, 36, 1.5, 2], [165, 54, 150, 19, 2.0, 1], [30, 118, 250, 32, 1.4, 0], [-190, 96, 220, 38, 1.5, 1], [-76, 52, 138, 10, 2.2, 0], [92, 36, 120, 8, 2.1, 0]])
    makeIsland(x, y, END_Z - dz, size, tall, { falls });
  // Over the valley: degrees left of straight ahead, distance, height, size.
  viewer = OVERLOOK;
  for (const [angle, d, y, size, tall, falls] of [[27, 200, 52, 27, 1.6, 1], [47, 118, 30, 19, 1.7, 2], [66, 190, 62, 34, 1.5, 2], [39, 270, 98, 28, 1.6, 0], [78, 105, 22, 11, 2.0, 1], [58, 74, 9, 6, 2.1, 0]]) {
    const a = angle * Math.PI / 180;
    makeIsland(OVERLOOK.x - Math.sin(a) * d, y, OVERLOOK.z - Math.cos(a) * d, size, tall, { falls, near: d < 125 });
  }
}

// ---------- The waterfall ----------
await building(0.7, 'Filling the rivers…');
const spray = (() => {
  const wall = new THREE.Mesh(cliffWall(WALL.r, WATERFALL.dir), rockLook(stone, moss, { tile: 7, sun: 0.75 })), spin = Math.atan2(WATERFALL.dir[1], WATERFALL.dir[0]);
  wall.position.set(WALL.x, 0, WALL.z);
  wall.receiveShadow = true;
  const group = new THREE.Group();
  group.add(wall);
  const at = (angle, r, y) => new THREE.Vector3(WALL.x + Math.cos(spin + angle) * r, y, WALL.z + Math.sin(spin + angle) * r);
  // The great fall: from the rim to the first ledge, on to the second, then into the pool.
  const levels = [a => wallHeight(a) + 0.15, a => ledgeHeight(a, 1) + 0.3, a => ledgeHeight(a, 0) + 0.3, () => WATER_LEVEL];
  const falls = [[13, 11.9, 4.4], [18, 7.4, 4.5], [24, 2.9, 4.8]].map(([width, start, leap], k) => {
    const lip = a => levels[k](a - spin), foot = a => levels[k + 1](a - spin), r = WALL.r + start;
    return { from: at(0, r, lip(spin)), out: WATERFALL.dir.map(v => -v), leap, drop: lip(spin) - foot(spin), width, soft: k < 2 ? 0.80 : 0.94, round: { x: WALL.x, z: WALL.z, r, angle: spin, lip, foot } };
  });
  for (const [angle, width] of SIDE_FALLS) {
    const y = wallHeight(angle) + 0.2;
    falls.push({ from: at(angle, WALL.r + 6.5, y), out: [-Math.cos(spin + angle), -Math.sin(spin + angle)], leap: 4.6, drop: y - WATER_LEVEL, width });
  }
  for (const f of falls) group.add(flora.makeFall(f));
  const made = flora.makeSpray(falls);
  group.add(made.group);
  scene.add(group);
  far.push(wall);
  return made;
})();

// ---------- Water ----------
POOLS.forEach(({ x, z, r }, i) => {
  const [fx, fz] = [WALL.x + WATERFALL.dir[0] * (WALL.r - 1), WALL.z + WATERFALL.dir[1] * (WALL.r - 1)];
  const water = i ? makeWater(r + 1, 0.10, { x: fx, z: fz, reach: 20, wall: WALL, dir: WATERFALL.dir }) : makeWater(r + 1, 0.03);     // calm mirror, then the waterfall's pool
  water.position.set(x, WATER_LEVEL, z);
  scene.add(water);
});

{
  const lake = makeWater(LAKE.r, 0.02);
  lake.position.set(LAKE.x, LAKE.y, LAKE.z);
  scene.add(lake);
}

// ---------- Floating seeds and sparks ----------
scene.add(flora.makeSeeds(Array.from({ length: SEEDS }, (_, i) => {
  if (i < SEEDS * 0.45) {                              // many of them around the great tree
    const a = random() * 6.28, r = between(18, 62);
    return [Math.cos(a) * r, between(1, 42), CLEARING_Z + Math.sin(a) * r, between(0.13, 0.26)];
  }
  const z = between(-PATH_LENGTH, 2);
  return [pathX(z) + between(-6, 6), between(1.4, 6), z, between(0.09, 0.2)];
})));
const sparks = flora.makeSparks(900);
scene.add(sparks);
{
  const beside = (count, near, far, low, high) => Array.from({ length: count }, () => {
    for (;;) {
      const z = between(END_Z - 25, 4), x = pathX(z) + (random() < 0.5 ? -1 : 1) * between(near, far);
      if (cliff(x, z) < 0.02 && !inWall(x, z)) return [x, Math.max(groundHeight(x, z), WATER_LEVEL) + between(low, high), z];
    }
  });
  const ring = (x, y, z, r, count, size) => Array.from({ length: count }, () => ({ x: x + between(-0.2, 0.2) * r, y: y + between(-0.3, 0.3) * r, z, r: r * between(0.6, 1.2), size: size * between(0.7, 1.3), speed: between(0.09, 0.16) * (random() < 0.5 ? -1 : 1) }));
  const [vx, vz] = OVERLOOK.at(75), [px, pz] = [-45, -160];
  scene.add(
    life.makeMoths(beside(420, 1.2, 9, 0.5, 2.6)),
    life.makeSpinners(beside(170, 1.8, 11, 0.2, 0.6)),
    life.makeFlyers([...ring(vx, 20, vz, 38, 14, 4.5), ...ring(0, 62, CLEARING_Z, 88, 14, 5), ...ring(px, 44, pz, 34, 6, 5)]),
    life.makePetals(420),
    life.makeMistBanks(30),
    life.makeShafts(beside(110, 4, 26, 0, 0).filter(([x, , z]) => !blocksView(x, z) && z > -230 || z < -380).map(([x, , z]) => [x, z])),
  );
}

const moments = MOMENTS && makeMoments(scene);

// ---------- Picture effects ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.7, 0.75));
composer.addPass(new OutputPass());

let under = 0;                         // 0..1: how far in under the great tree you are
const lens = () => (camera.aspect < 1 ? 74 : 60) + 17 * under;     // wider under the tree, which makes it tower
const SHARPEST = Math.min(devicePixelRatio, 2);
let sharpness = SHARPEST;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = lens();
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(sharpness);
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(sharpness);
  composer.setSize(innerWidth, innerHeight);
  blossom.uScale.value = spray.uScale.value = sparks.material.uniforms.uScale.value = innerHeight * sharpness;
}
addEventListener('resize', resize);
resize();

// Eases the resolution down when the computer can't keep up, and back up when it can.
let slowTime = 0, frames = -60, calm = 0, patience = 3;    // the first frames are always slow, so they don't count
function keepSmooth(ms) {
  if (ms > 250) return;                // tab was in the background
  if (++frames <= 0) return;
  slowTime += ms;
  if (frames < 40) return;
  const average = slowTime / frames;
  slowTime = frames = 0;
  if (average > 19.5) {
    if (sharpness > SHARPEST * 0.6) { sharpness = Math.max(SHARPEST * 0.6, sharpness * 0.88); resize(); }
    if (calm < 0) patience = Math.min(patience * 2, 60);   // the last step up was too much: wait longer next time
    calm = 0;
  } else if (++calm > patience && sharpness < SHARPEST) { sharpness = Math.min(SHARPEST, sharpness * 1.1); resize(); calm = -3; }
}

// ---------- Scroll and animation ----------
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollAmount = () => THREE.MathUtils.clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight), 0, 1);
const mouse = new THREE.Vector2(), glance = new THREE.Vector2();
const hand = new THREE.Vector3(0, -99, 0);
let touched = false;
addEventListener('pointermove', e => { touched = true; mouse.set(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); });
let progress = scrollAmount(), last = 0;
const ahead = new THREE.Vector3(), view = new THREE.Vector3(), facing = new THREE.Vector3();

// Near a stop, the same scrolling moves you less.
const SLOWDOWN = 6;                    // at a stop you move 1 + this many times slower
const nearness = (z, s, reach) => 1 - THREE.MathUtils.smoothstep(Math.abs(z - s.z), 0, reach);
const walked = [0];                    // scrolling needed to reach each half unit of the path
for (let i = 1; i <= (START_Z - WALK_END) * 2; i++)
  walked.push(walked[i - 1] + 1 + SLOWDOWN * STOPS.reduce((sum, s) => sum + nearness(START_Z - i / 2, s, s.reach), 0));
function zAt(amount) {
  const target = amount * walked.at(-1);
  let low = 0, high = walked.length - 1;
  while (high - low > 1) { const mid = (low + high) >> 1; walked[mid] <= target ? low = mid : high = mid; }
  return START_Z - (low + (target - walked[low]) / (walked[high] - walked[low])) / 2;
}

// Chooses the level of detail of everything again once the view has moved a little, a few kinds per frame.
const lastEye = new THREE.Vector3(0, 999, 0), lastDir = new THREE.Vector3(), eye = new THREE.Vector3(), dir = new THREE.Vector3();
let waiting = 0;
function refreshFields() {
  camera.getWorldDirection(view).setY(0).normalize();
  const jump = lastEye.distanceTo(camera.position);
  if (!waiting && (jump > 1.2 || lastDir.dot(view) < 0.9985)) {
    lastEye.copy(camera.position); lastDir.copy(view); eye.copy(camera.position); dir.copy(view);
    waiting = fields.length;
  }
  if (!waiting) return;
  const wide = Math.tan(camera.fov * Math.PI / 360) * camera.aspect * 1.25;
  for (let n = jump > 6 ? fields.length : 6; n > 0 && waiting; n--) fields[--waiting].update(eye, dir, wide);
}

function frame(ms) {
  const step = Math.min(ms - last, 100);
  keepSmooth(ms - last);
  last = ms;
  const time = still ? 0 : ms / 1000;
  progress += (scrollAmount() - progress) * (still ? 1 : 1 - Math.exp(-step / 260));

  const z = zAt(progress), x = pathX(z), az = z - 13;
  const deeper = THREE.MathUtils.smoothstep(END_Z - z, 0, END_Z - WALK_END);
  if (deeper !== under) { under = deeper; camera.fov = lens(); camera.updateProjectionMatrix(); }
  camera.position.set(x, EYE - 0.5 * under, z);      // level on purpose: following every bump of the ground feels like bobbing
  ahead.set(pathX(az) - x, 1.25, az - z).normalize();
  for (const s of STOPS) {             // turn towards the view, starting a little before the stop
    const near = nearness(z, s, s.reach * 1.6);
    if (near > 0) ahead.lerp(view.copy(s.look).sub(camera.position).normalize(), near).normalize();
  }
  facing.lerp(ahead, still || !facing.lengthSq() ? 1 : 1 - Math.exp(-step / 350));
  camera.lookAt(view.copy(camera.position).add(facing));
  if (!still) glance.lerp(mouse, 1 - Math.exp(-step / 400));
  camera.rotateY(-glance.x * 0.2);
  camera.rotateX(-glance.y * 0.12);
  camera.updateMatrixWorld();

  shared.uTime.value = time;
  shared.uWalker.value.set(x, 0, z);
  if (moments) {
    moments.update(still ? 999 : z, step / 1000);
    renderer.toneMappingExposure = EXPOSURE * (1 - 0.25 * moments.hush);
  }
  // Where the pointer meets the ground.
  view.set(mouse.x, -mouse.y, 0.5).unproject(camera).sub(camera.position).normalize();
  const t = view.y < -0.02 ? EYE / -view.y : 99;
  if (touched && t < 30) hand.set(camera.position.x + view.x * t, 0, camera.position.z + view.z * t); else hand.y = -99;
  if (hand.y < 0 || shared.uHand.value.y < 0) shared.uHand.value.copy(hand); else shared.uHand.value.lerp(hand, 1 - Math.exp(-step / 120));
  refreshFields();
  for (const thing of far) thing.visible = thing.position.distanceTo(camera.position) < FAR_VIEW;
  sky.position.copy(camera.position);
  // The shadow area travels with the camera, in whole steps so shadows don't shimmer.
  const sx = Math.round(x / 5) * 5, sz = Math.round(z / 5) * 5 - 20;
  if (!waiting && (moonlight.target.position.x !== sx || moonlight.target.position.z !== sz)) renderer.shadowMap.needsUpdate = true;
  if (!waiting) moonlight.target.position.set(sx, 0, sz);
  moonlight.position.copy(shared.uMoon.value).multiplyScalar(90).add(moonlight.target.position);
  for (const { parts, y, phase } of mountains) for (const part of parts) part.position.y = y + Math.sin(time * 0.18 + phase) * 0.9;
  composer.render();
  if (stats) showStats(step);
}
// Add ?stats to the address to see speed, resolution and triangles.
const stats = new URLSearchParams(location.search).has('stats') && document.body.appendChild(document.createElement('pre'));
let pace = 16;
if (stats) { stats.style.cssText = 'position:fixed;left:8px;top:8px;margin:0;color:#cfe9ee;font:12px monospace;z-index:2'; renderer.info.autoReset = false; }
function showStats(ms) {
  pace += (ms - pace) * 0.05;
  stats.textContent = `${(1000 / pace).toFixed(0)} fps  ${renderer.domElement.width}x${renderer.domElement.height}  ${(renderer.info.render.triangles / 1e6).toFixed(2)}M triangles  ${renderer.info.render.calls} draws`;
  renderer.info.reset();
}
await building(0.85, 'Lighting the forest…');
await renderer.compileAsync(scene, camera);
renderer.setAnimationLoop(frame);
setTimeout(loading.done, 300);       // the first frames are slow; let them pass unseen
