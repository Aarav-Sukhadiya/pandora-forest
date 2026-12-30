// Shape of the world: settings, ground height, the path you walk and the places to stop.
import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';

export const PATH_LENGTH = 475;
export const START_Z = 10, END_Z = START_Z - PATH_LENGTH;
export const CLEARING_Z = END_Z - 62;  // where the great glowing tree stands
export const CLEARING_SIZE = 75;
export const WALK_END = CLEARING_Z + 27;                // past END_Z the walk goes on, in under the great tree
export const EYE = 1.75;               // camera height

let seed = 11;
export const random = () => {          // same layout on every load
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
// Runs 'make' with its own random numbers, so it looks the same whatever else is in the scene.
export function withSeed(own, make) {
  const before = seed;
  seed = own;
  const made = make();
  seed = before;
  return made;
}
export const continueFrom = value => { seed = value; };      // picks the sequence up at a known point
export const between = (a, b) => a + random() * (b - a);
export const pick = list => list[Math.floor(random() * list.length)];

const simplex = new SimplexNoise({ random });
export const noise = (x, y, z = 0) => simplex.noise3d(x, y, z);
const { smoothstep } = THREE.MathUtils;   // (value, from, to)

export const pathX = z => (Math.sin(z * 0.045) * 7 + Math.sin(z * 0.021 + 1) * 5) * smoothstep(z, END_Z - 10, END_Z + 50);
// The same curve for shaders. Keep the two together.
export const pathGLSL = `float pathAt(float z) { return (sin(z * 0.045) * 7.0 + sin(z * 0.021 + 1.0) * 5.0) * smoothstep(${(END_Z - 10).toFixed(1)}, ${(END_Z + 50).toFixed(1)}, z); }\n`;

// ---------- Places to stop ----------
// dir: where you look from the path (x, z). spread and length: the view kept free of giant trees.
const place = (z, dx, dz, spread, length) => {
  const l = Math.hypot(dx, dz), x = pathX(z), dir = [dx / l, dz / l];
  return { x, z, dir, spread, length, at: d => [x + dir[0] * d, z + dir[1] * d] };
};
export const POOL = place(-66, -0.40, -1, 0.33, 110);      // looks towards the planet, so the water mirrors it
export const HOLLOW = place(-165, 0, -1, 0, 0);
export const WATERFALL = place(-262, 0.8, -0.6, 0.42, 75);
export const OVERLOOK = place(-349, -0.67, -0.74, 0.75, 130);

// Scrolling slows down within 'reach' of each stop, and the camera turns to 'look'.
const stop = (p, distance, height, reach = 14) => { const [x, z] = p.at(distance); return { z: p.z, reach, look: new THREE.Vector3(x, height, z) }; };
export const STOPS = [
  stop(POOL, 20, 4.5),
  { z: HOLLOW.z, reach: 14, look: new THREE.Vector3(pathX(-195), 8, -195) },
  stop(WATERFALL, 40, 14),
  stop(OVERLOOK, 100, 0),
  { z: END_Z, reach: 14, look: new THREE.Vector3(0, 33, CLEARING_Z) },
  { z: WALK_END, reach: 14, look: new THREE.Vector3(0, 21, CLEARING_Z) },
];

export const WATER_LEVEL = -0.7;
const fallAt = WATERFALL.at(34);
export const POOLS = [{ x: -12, z: -78, r: 10 }, { x: fallAt[0], z: fallAt[1], r: 21 }];
export const WALL = { x: fallAt[0], z: fallAt[1], r: 19 };   // cliffs around the waterfall's pool
export const inWall = (x, z, extra = 0) => { const d = Math.hypot(x - WALL.x, z - WALL.z); return d > WALL.r - 4 && d < WALL.r + 18 + extra && (x - WALL.x) * WATERFALL.dir[0] + (z - WALL.z) * WATERFALL.dir[1] > -12; };

export const CLIFF_DEPTH = 45;
export function cliff(x, z) {          // 0 = forest floor, 1 = valley
  const left = pathX(z) - x, end = OVERLOOK.z - 50 - THREE.MathUtils.clamp((left - 16) * 0.9, 0, 75);   // widens away from the path
  return smoothstep(left, 3, 10) * smoothstep(z, end - 30, end) * (1 - smoothstep(z, OVERLOOK.z + 9, OVERLOOK.z + 34));
}
// The lake below the floating islands. From the overlook it mirrors the planet.
export const LAKE = { x: OVERLOOK.x - 72, z: OVERLOOK.z - 92, y: -36, r: 36 };
export const inWater = (x, z, extra = 0) => POOLS.some(p => Math.hypot(x - p.x, z - p.z) < p.r + extra);
// True where a giant tree would stand in front of something worth seeing.
export function blocksView(x, z) {
  if (inWater(x, z, 5) || inWall(x, z, -6) || cliff(x, z) > 0.01) return true;
  if (z < HOLLOW.z + 12 && z > HOLLOW.z - 48 && Math.abs(x - pathX(z)) < 13) return true;
  return [POOL, WATERFALL, OVERLOOK].some(p => {
    const dx = x - p.x, dz = z - p.z, along = dx * p.dir[0] + dz * p.dir[1], across = Math.abs(dx * p.dir[1] - dz * p.dir[0]);
    return along > 0 && along < p.length && across < 6 + along * p.spread;
  });
}

// True right in front of a stop, where even a fern would hide the view.
export const foreground = (x, z) => [POOL, WATERFALL, OVERLOOK].some(p => {
  const dx = x - p.x, dz = z - p.z, along = dx * p.dir[0] + dz * p.dir[1];
  return along > 0 && along < 20 && Math.abs(dx * p.dir[1] - dz * p.dir[0]) < 1.5 + along * 0.55;
});

export function groundHeight(x, z) {
  const away = Math.abs(x - pathX(z));
  let wild = smoothstep(away, 1.2, 9) * smoothstep(Math.hypot(x, z - CLEARING_Z), CLEARING_SIZE * 0.5, CLEARING_SIZE * 1.3);
  // Level ground between the path and the waterfall, so its pool can be seen.
  const toFall = THREE.MathUtils.clamp((x - WATERFALL.x) * WATERFALL.dir[0] + (z - WATERFALL.z) * WATERFALL.dir[1], 0, 28), [fx, fz] = WATERFALL.at(toFall);
  wild *= smoothstep(Math.hypot(x - fx, z - fz), 9, 20);
  wild *= smoothstep(Math.hypot(x - WALL.x, z - WALL.z), WALL.r + 12, WALL.r + 26);
  let dug = cliff(x, z) * CLIFF_DEPTH;
  for (const p of POOLS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > p.r + 12) continue;
    wild *= smoothstep(d, p.r, p.r + 12);
    dug += 2.2 * (1 - smoothstep(d, p.r - 2.5, p.r + 1));
  }
  const hills = noise(x * 0.03, z * 0.03) * 2.2 + noise(x * 0.1, z * 0.1, 5) * 0.7 + away * 0.06;
  return hills * wild + noise(x * 0.35, z * 0.35, 9) * 0.1 - dug;
}
