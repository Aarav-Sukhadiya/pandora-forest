// Floating mountains and the cliff behind the waterfall.
import * as THREE from 'three';
import { noise } from './world.js';
import { night } from './glow.js';

const ridge = (x, y, z) => 1 - Math.abs(noise(x, y, z)) * 2;      // sharp crests, soft valleys
const { smoothstep, lerp } = THREE.MathUtils;

function grid(columns, rows, closed, place) {                     // place(column 0..1, row 0..1) -> [x, y, z, shade]
  const pos = [], color = [], index = [], across = closed ? columns : columns + 1;
  for (let j = 0; j <= rows; j++) for (let i = 0; i < across; i++) {
    const [x, y, z, shade] = place(i / columns, j / rows);
    pos.push(x, y, z); color.push(shade, shade, shade);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const a = j * across + i, b = j * across + (i + 1) % across, c = a + across, d = b + across;
    index.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

// A table of rock with sheer, fluted sides that break up into hanging spires. Real size, so the texture stays sharp.
export function floatingRock(size, tall, seed, fine = 1) {
  const edge = a => 1 + 0.30 * noise(Math.cos(a) * 1.1, Math.sin(a) * 1.1, seed) + 0.13 * noise(Math.cos(a) * 3, Math.sin(a) * 3, seed + 5);
  const top = (x, z) => 0.10 * noise(x * 1.6, z * 1.6, seed + 9) + 0.16 * Math.max(0, ridge(x * 0.9, z * 0.9, seed + 2)) * Math.max(0, 1 - Math.hypot(x, z));
  const geometry = grid(Math.round(150 * fine), Math.round(130 * fine), true, (u, v) => {
    const a = -u * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), rim = edge(a);
    if (v < 0.22) { const r = (v / 0.22) * rim, x = c * r, z = s * r; return [x * size, top(x, z) * size, z * size, 1]; }
    const t = (v - 0.22) / 0.78;
    const flute = ridge(c * 2.6 + seed, t * 0.5, s * 2.6), crack = ridge(c * 7 + seed, t * 1.6, s * 7), strata = noise(c * 1.5, t * 13, s * 1.5 + seed);
    let r = rim * (1 - 0.10 * smoothstep(t, 0, 0.08)) * (1 - t ** 1.7) ** 0.8;
    r *= 1 + 0.20 * flute * smoothstep(t, 0, 0.2) + 0.06 * crack + 0.035 * strata;
    const x = c * r, z = s * r, spire = Math.max(0, ridge(x * 2.4 + seed, z * 2.4, 3)) ** 1.5;
    const y = top(c * rim, s * rim) * (1 - smoothstep(t, 0, 0.1)) - t * tall * (0.72 + 0.25 * noise(c * 1.3, s * 1.3, seed + 3)) - spire * t * tall * 0.5;
    return [x * size, y * size, z * size, (0.45 + 0.55 * smoothstep(flute * 0.7 + crack * 0.3, -0.5, 0.7)) * (1 - 0.35 * t)];
  });
  return { geometry, edge, top };
}

// A horseshoe of cliffs around the pool. angle 0 is straight behind the water.
export const WALL_ANGLE = 1.95;
// Thin falls on the sides: angle on the cliff, width. The rock is worn smooth behind each.
export const SIDE_FALLS = [[-0.80, 2.6], [0.83, 3.2], [-1.03, 1.3], [1.08, 1.6], [-1.26, 1.0]];
export const FALLS = [[0, 23], ...SIDE_FALLS];
// The great fall in the middle comes down in three steps, wider each time.
const LEDGES = [0.33, 0.65];                                      // share of the way up
const middle = angle => 1 - smoothstep(Math.abs(angle), 0.54, 0.72);
export const ledgeHeight = (angle, k) => -4 + (wallHeight(angle) + 4) * (LEDGES[k] + 0.022 * noise(angle * 5, k * 9));
const worn = (angle, radius) => Math.max(...SIDE_FALLS.map(([a, w]) => 1 - smoothstep(Math.abs(angle - a), w / radius * 0.5 + 0.02, w / radius * 0.5 + 0.13)));
export function wallHeight(angle) {
  const h = 33 + 7 * noise(angle * 1.4, 3.3) * smoothstep(Math.abs(angle), 0, 0.7) + 2 * noise(angle * 5, 8) * smoothstep(Math.abs(angle), 0.2, 0.7) - 0.7 * noise(angle * 9, 4) - 3.5 * Math.exp(-((angle / 0.25) ** 2));
  return h * (1 - smoothstep(Math.abs(angle), 1.2, WALL_ANGLE) ** 1.5) * (1 + 0.16 * noise(angle * 9, 31) * smoothstep(Math.abs(angle), 1.2, 1.5));
}
export function cliffWall(radius, dir) {
  const spin = Math.atan2(dir[1], dir[0]);
  return grid(300, 230, false, (u, v) => {
    const angle = (u * 2 - 1) * WALL_ANGLE, h = wallHeight(angle), across = angle * radius;
    let r, y, shade = 1;
    if (v < 0.66) {
      const t = v / 0.66, sheer = worn(angle, radius);
      y = lerp(-4, h, t);
      const flute = ridge(across / 7, y * 0.035, 1.7), crack = ridge(across / 2.3, y * 0.13, 4), strata = noise(across / 9, y * 0.55, 7);
      const ledge = smoothstep(t, 0.40, 0.44) * (1.2 + 2 * noise(angle * 2, 12)) + smoothstep(t, 0.72, 0.75) * (1 + 1.6 * noise(angle * 2.6, 20));
      r = radius + t * 2.5 + Math.max(0, ledge) - (flute * 2.5 + crack * 0.9 + strata * 0.6) * (1 - 0.5 * t ** 6);
      r = lerp(r, radius + 3 + t * 1.5 - crack * 0.5 - strata * 0.45, sheer);
      const c = middle(angle), up = k => smoothstep(y, ledgeHeight(angle, k), ledgeHeight(angle, k) + 0.7);
      r = lerp(r, radius + 0.5 + 4.5 * up(0) + 4.5 * up(1) + t * 0.6 - Math.max(0, flute) * 0.9 - crack * 0.55 - strata * 0.5, c);
      shade = 0.4 + 0.6 * smoothstep(flute * 0.6 + crack * 0.4, -0.5, 0.7);
      shade *= 1 - 0.25 * Math.max(c, sheer);                     // wet rock is darker
    } else if (v < 0.83) { const t = (v - 0.66) / 0.17; r = radius + lerp(4.7, 10.4, middle(angle)) + t * 5.5; y = h + noise(across / 4, t * 2, 5) * 0.7 * t; }
    else { const t = (v - 0.83) / 0.17; r = radius + lerp(10.2, 15.9, middle(angle)) + t * 7; y = lerp(h, -5, t ** 1.4) + noise(across / 5, t * 4, 2) * 1.5 * t; }
    const a = spin + angle;
    return [Math.cos(a) * r, y, Math.sin(a) * r, shade];
  });
}

// Wet rock with moss, sampled from three sides. Lit softly from behind the viewer by the same sun that lights the planet.
export function rockLook({ map, normalMap }, moss, { tile = 5, sun = 1 } = {}) {
  return night(new THREE.MeshStandardMaterial({ roughness: 0.82, vertexColors: true }), {
    veins: `
      vec3 wn = inverseTransformDirection(normal, viewMatrix), w = pow(abs(wn), vec3(4.0)); w /= w.x + w.y + w.z;
      vec3 q = vLocal / ${tile.toFixed(1)};
      #define ROCK(t, s) (texture2D(t, q.zy * s).rgb * w.x + texture2D(t, q.xz * s).rgb * w.y + texture2D(t, q.xy * s).rgb * w.z)
      vec3 stone = ROCK(uRock, 1.0) * 0.6 + ROCK(uRock, 0.23) * 0.4;
      vec2 nx = texture2D(uRockN, q.zy).xy * 2.0 - 1.0, ny = texture2D(uRockN, q.xz).xy * 2.0 - 1.0, nz = texture2D(uRockN, q.xy).xy * 2.0 - 1.0;
      vec3 carpet = ROCK(uMoss, 2.6);
      wn = normalize(wn + (vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz.xy, 0.0) * w.z) * 1.1);
      normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
      float shade = vColor.r, grey = dot(stone, vec3(0.33));
      float patches = noise3(vLocal * 0.35) * 0.6 + noise3(vLocal * 1.3) * 0.4;
      float moss = smoothstep(0.35, 0.75, wn.y * 0.95 + patches * 0.62 - 0.10);
      float tuft = noise3(vLocal * 5.0) * 0.55 + noise3(vLocal * 14.0) * 0.45;
      moss *= smoothstep(0.15, 0.55, tuft + moss * 0.35);
      float drips = smoothstep(0.55, 0.75, noise3(vLocal * vec3(0.9, 0.10, 0.9))) * 0.45;       // green trails running down
      moss = clamp(moss + drips * (1.0 - moss), 0.0, 1.0);
      stone = mix(vec3(grey), stone, 0.15) * 1.25 * vec3(0.95, 1.0, 1.12) * (0.75 + 0.5 * patches);
      diffuseColor.rgb = mix(stone, carpet * vec3(0.28, 0.75, 0.42) * (0.55 + tuft), moss) * shade * shade * 1.15;
      float key = max(dot(wn, normalize(vec3(-0.55, 0.45, 0.75))), 0.0);
      light = diffuseColor.rgb * (vec3(0.34, 0.52, 0.80) * key + vec3(0.035, 0.08, 0.11)) * ${sun.toFixed(2)};
      vec3 at = fract(vLocal * 2.2) - 0.5;
      light += vec3(0.10, 0.75, 0.85) * step(0.975, hash3(floor(vLocal * 2.2))) * smoothstep(0.32, 0.05, length(at)) * moss * 0.9;`,
    extra: shader => {
      shader.uniforms.uRock = { value: map };
      shader.uniforms.uMoss = { value: moss.map };
      shader.uniforms.uRockN = { value: normalMap };
      shader.fragmentShader = 'uniform sampler2D uRock, uRockN, uMoss;\n' + shader.fragmentShader;
    },
  });
}
