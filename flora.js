// Shapes made in code: giant trees, glowing plants, vines, the great tree and seeds.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { between, noise, random } from './world.js';
import { mistGLSL, momentGLSL, shared } from './glow.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// ---------- Trunks with spreading roots (1 unit wide, 'height' tall) ----------
export function giantTrunk(height, roots, twist = 0.5) {
  const around = 96, up = 90;
  const g = new THREE.CylinderGeometry(1, 1, 1, around, up, true), p = g.attributes.position, uv = g.attributes.uv;
  const offset = random() * 100;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 0.5) ** 1.9, y = t * height;        // more detail near the ground
    const a = Math.atan2(p.getZ(i), p.getX(i)) + y * twist * 0.06;
    const flare = Math.exp(-y * 0.55);
    const rib = Math.abs(Math.cos(a * roots / 2 + noise(Math.cos(a), Math.sin(a), offset) * 1.4)) ** 2.5;
    let r = 0.72 + 0.28 * Math.exp(-y * 0.12) - t * 0.18;
    r += flare * (0.35 + rib * 2.3) + rib * 0.13;
    r += noise(Math.cos(a) * 1.5, y * 0.25, Math.sin(a) * 1.5 + offset) * 0.13 + noise(Math.cos(a) * 5, y * 0.8, Math.sin(a) * 5 + offset) * 0.035;
    r *= 1 - 0.92 * THREE.MathUtils.smoothstep(t, 0.74, 1);
    const lean = noise(y * 0.045, offset) * t * 2.2;
    p.setXYZ(i, Math.cos(a) * r + lean, y - 0.6, Math.sin(a) * r + lean * 0.5);
    uv.setXY(i, uv.getX(i) * 4, y * 0.32);
  }
  g.computeVertexNormals();
  return g;
}

// ---------- Branches and vines ----------
function tube(points, radius, segments = 24, sides = 8) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, segments, 1, sides), p = g.attributes.position, uv = g.attributes.uv, c = V();
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / (sides + 1)) / segments, r = typeof radius === 'function' ? radius(t) : radius;
    curve.getPointAt(t, c);
    p.setXYZ(i, c.x + (p.getX(i) - c.x) * r, c.y + (p.getY(i) - c.y) * r, c.z + (p.getZ(i) - c.z) * r);
    uv.setXY(i, uv.getY(i) * 2, uv.getX(i) * curve.getLength() * 0.4);
  }
  g.computeVertexNormals();
  return g;
}
export function branchSet(count, height, reach) {      // big limbs near the top of a giant tree
  const parts = [], ends = [];
  for (let i = 0; i < count; i++) {
    const a = i / count * TAU + between(-0.3, 0.3), y = height * between(0.55, 0.95), r = reach * between(0.6, 1.1);
    const end = V(Math.cos(a) * r, y + between(1.5, 5), Math.sin(a) * r);
    parts.push(tube([V(0, y - 2, 0), V(Math.cos(a) * r * 0.35, y - 0.3 + between(-0.5, 0.8), Math.sin(a) * r * 0.35),
      V(Math.cos(a + 0.12) * r * 0.7, y + between(0.3, 2), Math.sin(a + 0.12) * r * 0.7), end], t => 0.42 * (1 - t * 0.85)));
    ends.push(end, V(end.x * 0.65, y + 1.4, end.z * 0.65));
  }
  return { geometry: mergeGeometries(parts), ends };
}
export function hangingVine() {                       // 1 unit long, hangs down from 0
  const parts = [tube([V(0, 0, 0), V(0.02, -0.4, 0.01), V(-0.01, -0.8, 0.02), V(0, -1, 0)], 0.0022, 20, 4)];
  for (let i = 0; i < 26; i++) {
    const y = -random(), s = between(0.002, 0.0038);
    parts.push(new THREE.SphereGeometry(s, 6, 5).scale(1, 1.6, 1).translate(between(-0.008, 0.008), y, between(-0.008, 0.008)));
  }
  return mergeGeometries(parts);
}

// ---------- Glowing plants; colour holds how strongly each part glows ----------
function strength(g, value) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3), v = V();
  for (let i = 0; i < p.count; i++) c.fill(value(v.fromBufferAttribute(p, i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
export function mushroomCluster() {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const h = between(0.15, 0.55), r = h * between(0.28, 0.45), x = between(-0.3, 0.3), z = between(-0.3, 0.3), lean = between(-0.08, 0.08);
    parts.push(strength(tube([V(x, -0.05, z), V(x + lean * 0.3, h * 0.5, z), V(x + lean, h, z)], t => 0.022 * (1.5 - t) * (0.6 + h), 8, 7), v => 0.1 + 0.25 * v.y / h));
    const outline = [[0, r * 0.62], [r * 0.45, r * 0.55], [r * 0.85, r * 0.25], [r, -0.02], [r * 0.93, -0.035], [r * 0.6, 0.03], [r * 0.1, 0.06]].map(q => new THREE.Vector2(...q));
    parts.push(strength(new THREE.LatheGeometry(new THREE.SplineCurve(outline).getPoints(18), 26), v => {
      const e = Math.hypot(v.x, v.z) / r, under = v.y < r * 0.12;
      return under ? 0.9 * (0.55 + 0.45 * Math.abs(Math.sin(Math.atan2(v.z, v.x) * 20))) : 0.12 + 0.75 * e ** 5;
    }).translate(x + lean, h, z));
  }
  return mergeGeometries(parts);
}
export function giantMushroom(detail = 1) {           // 1 unit tall, leans towards +x
  const r = 0.42, lean = 0.2;
  const outline = [[0, 0.24], [0.17, 0.215], [0.33, 0.12], [r, -0.03], [0.4, -0.05], [0.25, 0], [0.04, 0.03]].map(q => new THREE.Vector2(...q));
  return mergeGeometries([
    strength(tube([V(0, -0.08, 0), V(-0.02, 0.35, 0.02), V(lean * 0.45, 0.72, 0), V(lean, 1, 0)], t => 0.075 - 0.075 * t + 0.045 * t * t, Math.round(24 * detail), Math.round(18 * detail)), v => 0.06 + 0.3 * v.y ** 2),
    strength(new THREE.LatheGeometry(new THREE.SplineCurve(outline).getPoints(Math.round(24 * detail)), Math.round(240 * detail)), v => {
      const e = Math.hypot(v.x, v.z) / r;
      return v.y < 0.03 ? 0.75 * (0.4 + 0.6 * Math.abs(Math.sin(Math.atan2(v.z, v.x) * 24))) * (0.45 + 0.55 * e) : 0.1 + 0.7 * e ** 6;
    }).rotateZ(-0.12).translate(lean, 1, 0),
  ]);
}
// How far two giant mushrooms { x, z, size, turn } reach into each other (above 0 = overlapping), and the direction between them.
export function giantOverlap(a, b) {
  const [low, tall] = a.size < b.size ? [a, b] : [b, a];
  const cap = g => [g.x + Math.cos(g.turn) * 0.2 * g.size, g.z - Math.sin(g.turn) * 0.2 * g.size];
  const under = low.size * 1.35 < tall.size * 0.85;       // a small one fits below a tall one's cap, but not in its stem
  const [ax, az] = cap(low), [bx, bz] = under ? [tall.x, tall.z] : cap(tall);
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz) || 1e-3, need = low.size * 0.43 + (under ? tall.size * 0.18 : tall.size * 0.43) + 0.5;
  return { low, tall, by: need - d, dx: dx / d, dz: dz / d };
}
// Pushes giant mushrooms apart until none overlap, and drops any that still don't fit. 'keep' holds each one in its allowed area.
export function spreadGiants(list, keep = () => {}) {
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const { low, tall, by, dx, dz } = giantOverlap(list[i], list[j]);
      if (by <= 0) continue;
      const push = by * 0.5 + 0.01;
      low.x -= dx * push; low.z -= dz * push; tall.x += dx * push; tall.z += dz * push;
      keep(low); keep(tall);
      moved = true;
    }
    if (!moved) break;
  }
  const fits = [];
  for (const g of [...list].sort((a, b) => b.size - a.size)) if (fits.every(o => giantOverlap(g, o).by <= 0.02)) fits.push(g);
  return fits;
}
export function lilyPad() {
  const g = new THREE.RingGeometry(0.02, 1, 36, 5, 0.2, TAU - 0.4).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, 0.1 * Math.hypot(p.getX(i), p.getZ(i)) ** 8);
  g.computeVertexNormals();
  return strength(g, v => 0.08 + 0.8 * Math.hypot(v.x, v.z) ** 7 + 0.2 * Math.abs(Math.cos(Math.atan2(v.z, v.x) * 7)) ** 20);
}
export function spiralPlant() {                       // the big coiled plants that curl up when touched
  const N = 150, turns = 2.4, pos = [], col = [], index = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = t * turns * TAU, r = 0.05 + 0.42 * t ** 0.8, y = 1.55 - t * 0.75;
    const wide = 0.32 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) ** 0.5 + 0.03;
    for (let j = 0; j <= 8; j++) {
      const s = j / 8, rr = r + wide * s, flutter = Math.sin(a * 9) * 0.02 * s;
      pos.push(Math.cos(a) * rr, y + Math.sin(s * 1.9) * wide * 0.6 + flutter, Math.sin(a) * rr);
      const g = 0.10 + 0.9 * s ** 5 + 0.35 * Math.max(0, Math.sin(a * 14)) ** 6 * (1 - s);
      col.push(g, g, g);
      if (i < N && j < 8) { const q = i * 9 + j; index.push(q, q + 9, q + 1, q + 1, q + 9, q + 10); }
    }
  }
  const coil = new THREE.BufferGeometry();
  coil.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  coil.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  coil.setIndex(index);
  coil.computeVertexNormals();
  const stem = strength(tube([V(0, -0.1, 0), V(0.04, 0.7, 0.02), V(0, 1.6, 0)], t => 0.06 - t * 0.03, 14, 9), v => 0.05 + 0.1 * v.y);
  stem.deleteAttribute('uv');
  return mergeGeometries([coil, stem]);
}
export function lanternPlant() {                      // arching stalks with glowing pods
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU + between(-0.3, 0.3), h = between(0.8, 1.6), r = between(0.3, 0.7), x = Math.cos(a), z = Math.sin(a);
    parts.push(strength(tube([V(0, -0.05, 0), V(x * r * 0.3, h * 0.7, z * r * 0.3), V(x * r * 0.75, h, z * r * 0.75), V(x * r, h * 0.86, z * r)], t => 0.014 - t * 0.008, 20, 6), v => 0.05 + 0.2 * v.y / h));
    const pod = new THREE.SphereGeometry(0.075, 16, 14);
    pod.scale(0.8, 1.5, 0.8);
    parts.push(strength(pod, v => 0.55 + 0.45 * Math.abs(Math.sin(Math.atan2(v.z, v.x) * 4))).translate(x * r, h * 0.86 - 0.1, z * r));
  }
  return mergeGeometries(parts);
}
export function glowGrass(blades = 46, w = 0.008) {
  const pos = [], col = [];
  for (let i = 0; i < blades; i++) {
    const x = between(-0.5, 0.5), z = between(-0.5, 0.5), a = random() * TAU, h = between(0.12, 0.42), lx = Math.cos(a) * h * 0.45, lz = Math.sin(a) * h * 0.45;
    for (let s = 0; s < 3; s++) {
      const at = (q, side) => [x + lx * q * q + side * w * (1 - q) * Math.sin(a), h * q, z + lz * q * q - side * w * (1 - q) * Math.cos(a)];
      const q0 = s / 3, q1 = (s + 1) / 3;
      for (const [q, side] of [[q0, -1], [q0, 1], [q1, 1], [q0, -1], [q1, 1], [q1, -1]]) { pos.push(...at(q, side)); const g = 0.03 + 0.55 * q ** 4; col.push(g, g, g); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- The great tree: a braided trunk, branches that fork four times, thousands of glowing tendrils ----------
export function greatTree(scale) {
  const wood = [], strands = [], blossoms = [];
  const front = a => Math.abs(Math.atan2(Math.sin(a - TAU / 4), Math.cos(a - TAU / 4)));      // angle away from the path, which arrives along +z
  // Trunk: stems wound round a core.
  wood.push(tube([V(0, -1, 0), V(0.1, 3, 0), V(-0.1, 6.5, 0.1), V(0, 10, 0)], t => 1.45 - 0.5 * Math.sin(t * Math.PI) + 0.25 * t, 40, 32));
  for (let i = 0; i < 15; i++) {
    const a = i / 15 * TAU, turn = between(1.7, 2.5), thick = between(0.42, 0.72);
    const points = [[3.6, -0.7], [2.2, 0.9], [1.45, 3], [1.15, 5.4], [1.3, 7.8], [1.9, 10.2]].map(([r, y], k) => {
      const b = a + turn * k / 5, q = r + between(-0.12, 0.2);
      return V(Math.cos(b) * q, y, Math.sin(b) * q);
    });
    wood.push(tube(points, t => (thick * (1.15 - 0.5 * t) + 0.05 * Math.sin(t * 17 + i * 2)) * Math.sqrt(1.001 - Math.max(0, (t - 0.84) / 0.16) ** 2), 110, 24));
  }
  // Roots that snake out over the meadow.
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * TAU + between(-0.1, 0.1), far = between(6.5, 14) * (0.5 + 1.25 / scale), thick = between(0.28, 0.6), points = [];
    if (front(a) < 0.2) continue;
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, r = 2 + (far - 2) * t, b = a + Math.sin(t * 5 + i) * 0.13 * (0.3 + t);
      points.push(V(Math.cos(b) * r, 1.5 * (1 - t) ** 3.2 + 0.05 + 0.10 * Math.sin(t * 9 + i * 3) - 0.22 * t, Math.sin(b) * r));
    }
    wood.push(tube(points, t => thick * (1 - t) ** 0.8 + 0.03, 60, 16));
  }
  // Branches.
  const segments = [24, 14, 9, 6], sides = [14, 10, 7, 5], lengths = [5.0, 3.6, 2.7, 2.0], hangs = [0, 9, 17, 16];
  function grow(from, direction, thick, level) {
    const d = direction.clone().normalize(), points = [from.clone()], length = lengths[level] * between(0.8, 1.2);
    for (let i = 1; i <= 4; i++) {
      d.x += between(-0.2, 0.2); d.z += between(-0.2, 0.2); d.y += [0.02, -0.10, -0.17, -0.26][level] + between(-0.08, 0.08);
      d.normalize();
      points.push(points[i - 1].clone().addScaledVector(d, length / 4));
    }
    wood.push(tube(points, t => thick * (level === 3 ? 1 - 0.93 * t : 1 - 0.48 * t), segments[level], sides[level]));
    const curve = new THREE.CatmullRomCurve3(points);
    for (let i = 0; i < hangs[level]; i++) {
      const at = curve.getPointAt(level === 1 ? between(0.4, 1) : random()), a = Math.atan2(at.z, at.x), r = Math.hypot(at.x, at.z);
      // The hem is uneven, and lifts like a curtain where the path comes in.
      const hem = 1.5 + 1.6 * noise(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 5) + 5.2 * Math.exp(-((front(a) / 0.42) ** 2)) + (r < 4 ? (4 - r) * 1.6 : 0);
      const long = random() < 0.36 ? between(0.75, 1) : between(0.12, 0.6);
      const length = (at.y - hem) * long;
      if (length > 0.5) strands.push([at.x, at.y, at.z, length].map(v => v * scale));
    }
    if (level >= 2) for (let i = 0; i < (level === 3 ? 13 : 6); i++) {
      const at = curve.getPointAt(random());
      blossoms.push([(at.x + between(-0.35, 0.35)) * scale, (at.y + between(-0.1, 0.45)) * scale, (at.z + between(-0.35, 0.35)) * scale, between(0.35, 1)]);
    }
    if (level === 3) return;
    const fork = (at, dir, k) => {
      const out = V(at.x, 0, at.z).normalize();
      grow(at, V(dir.x + out.x * 0.35 + between(-0.75, 0.75), dir.y + between(-0.3, 0.45), dir.z + out.z * 0.35 + between(-0.75, 0.75)), thick * k, level + 1);
    };
    fork(points[4], d, 0.50); fork(points[4], d, 0.44);
    if (level < 2 || random() < 0.7) fork(curve.getPointAt(between(0.45, 0.75)), d, 0.40);
    if (level === 0) fork(curve.getPointAt(between(0.6, 0.85)), d, 0.42);
  }
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU * 3 + between(-0.15, 0.15), up = i % 5 === 0 ? between(1.5, 2.2) : i % 3 === 0 ? between(0.75, 1.0) : between(0.25, 0.65);
    grow(V(Math.cos(a) * 0.9, between(8.4, 10), Math.sin(a) * 0.9), V(Math.cos(a), up, Math.sin(a)), between(0.5, 0.68), 0);
  }
  // A bigger crown needs more threads and blossoms to stay as dense.
  const more = Math.max(0, Math.round((scale / 2.5) ** 2) - 2), near = 0.16 * scale;
  for (const s of strands.slice()) for (let i = 0; i < more; i++) strands.push([s[0] + between(-near, near), s[1], s[2] + between(-near, near), s[3] * between(0.55, 1)]);
  for (const b of blossoms.slice()) { b[3] *= 1.5; for (let i = 0; i < more; i++) blossoms.push([b[0] + between(-near, near), b[1] + between(-near, near) * 0.5, b[2] + between(-near, near), between(0.5, 1.5)]); }
  const geometry = mergeGeometries(wood).scale(scale, scale, scale), uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);   // keeps the bark its normal size
  return { wood: geometry, strands, blossoms };
}
// Soft tufts of light along the twigs. places: [x, y, z, size]
export function makeBlossoms(places, inner, outer) {
  const g = new THREE.BufferGeometry(), uScale = { value: 1 };
  g.setAttribute('position', new THREE.Float32BufferAttribute(places.flatMap(p => p.slice(0, 3)), 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(places.map(p => p[3]), 1));
  const mesh = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uScale, uInner: { value: new THREE.Color(inner) }, uOuter: { value: new THREE.Color(outer) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float size; uniform float uTime, uScale; varying float vG, vS;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz; float s = position.x * 3.1 + position.z * 1.7;
        p += vec3(sin(uTime * 0.7 + s), 0.5 * sin(uTime * 0.9 + s * 2.0), cos(uTime * 0.6 + s)) * 0.12;
        vG = (0.6 + 0.4 * sin(uTime * (0.7 + size) + s * 5.0)) * (0.45 + 0.55 * smoothstep(-0.6, 0.8, dot(normalize(position.xz), normalize(cameraPosition.xz - modelMatrix[3].xz)))); vS = fract(s * 0.37);
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uScale * size * 1.25 / max(-mv.z, 1.0), 2.0, 90.0);
      }`,
    fragmentShader: `varying float vG, vS; uniform vec3 uInner, uOuter;
      void main() {
        vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0, petals = 0.86 + 0.14 * cos(atan(q.y, q.x) * 5.0 + vS * 6.28);
        float body = pow(smoothstep(petals, 0.0, r), 1.6);
        gl_FragColor = vec4((mix(uOuter, uInner, body) * body * 0.42 + vec3(1.0, 0.8, 1.0) * smoothstep(0.16, 0.0, r) * 0.28) * vG, 1.0);
      }`,
  }));
  return { mesh, uScale };
}
export function makeStrands(strands, colorTop, colorTip) {
  const steps = 20, count = strands.length;
  const strip = new THREE.PlaneGeometry(1, 1, 1, steps).translate(0, -0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = strip.index;
  g.attributes.position = strip.attributes.position;
  g.setAttribute('root', new THREE.InstancedBufferAttribute(new Float32Array(strands.flat()), 4));
  g.setAttribute('chance', new THREE.InstancedBufferAttribute(new Float32Array(count).map(random), 1));
  g.instanceCount = count;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uTop: { value: new THREE.Color(colorTop) }, uTip: { value: new THREE.Color(colorTip) } },
    side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec4 root; attribute float chance; uniform float uTime;
      varying float vT, vX, vChance, vLong, vNear; varying vec3 vP;
      void main() {
        float t = -position.y;
        vec3 p = (modelMatrix * vec4(root.xyz, 1.0)).xyz;
        float gust = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(dot(p.xz, vec2(0.075, 0.05)) - uTime * 0.85), 2.0);
        vNear = smoothstep(-0.9, 0.9, dot(normalize(root.xz + 0.001), normalize(cameraPosition.xz - modelMatrix[3].xz)));     // the far side is dimmer, which gives depth
        p.y -= t * root.w;
        float bend = t * t * min(root.w, 22.0) * 0.075 * gust;
        p.x += (sin(uTime * 0.7 + root.x * 0.35 + t * 2.5) + 0.6) * bend;
        p.z += cos(uTime * 0.55 + root.z * 0.35 + t * 2.0) * bend;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - p));
        p += side * position.x * max(0.13, distance(cameraPosition, p) * 0.0016);
        vT = t; vX = position.x * 2.0; vChance = chance; vLong = t * root.w; vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vT, vX, vChance, vLong, vNear; varying vec3 vP; uniform vec3 uTop, uTip;
      ${mistGLSL} ${momentGLSL}
      void main() {
        // A thread with small leaves of light along it; from afar they melt into an even glow.
        float u = vLong * 2.1 + vChance * 9.0, x = abs(vX), leaf = 0.95 * sin(fract(u) * 3.1416);
        float leaves = mix(smoothstep(leaf, leaf - 0.4, x), 0.55 * max(1.0 - x, 0.0), smoothstep(0.12, 0.45, fwidth(u)));
        float thread = smoothstep(0.35, 0.0, x);
        float travel = pow(0.5 + 0.5 * sin(vLong * 0.35 - uTime * 1.5 + vChance * 6.28), 10.0);
        float g = (0.08 + leaves * 0.42 + thread * 0.16) * (0.30 + 0.85 * vT) * (1.0 + travel * 1.8) + smoothstep(0.965, 1.0, vT) * smoothstep(1.0, 0.2, x) * 0.7;
        // In a moment, light pours down all the threads together.
        float pour = pow(0.5 + 0.5 * sin(vP.y * 0.22 + uMoment.w * 1.5), 5.0) * uMoment.z * smoothstep(105.0, 80.0, distance(vP.xz, uMoment.xy));
        g *= (1.0 - 0.55 * uHush) * (1.0 + 1.3 * pour);
        vec3 c = mix(uTop, uTip, clamp(vT * 0.85 + vChance * 0.3 - 0.1, 0.0, 1.0));
        c = mix(c, vec3(0.45, 0.80, 1.0), step(0.88, vChance) * 0.7);
        c *= c * g * 0.62 * (0.25 + 0.85 * fract(vChance * 7.3)) * (0.16 + 0.84 * vNear) * smoothstep(0.0, 0.03, vT);
        gl_FragColor = vec4(c * exp(-distance(cameraPosition, vP) * 0.006), 1.0);
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- Floating seeds of the great tree, like tiny jellyfish ----------
export function makeSeeds(places) {
  const lines = [];
  for (let i = 0; i < 34; i++) {                      // a crown of fine hairs
    const a = i * 2.39996, up = 1 - i / 34 * 1.15, r = Math.sqrt(Math.max(0, 1 - up * up));
    lines.push(tube([V(0, 0, 0), V(Math.cos(a) * r * 0.55, up * 0.42, Math.sin(a) * r * 0.55), V(Math.cos(a) * r, up * 0.62, Math.sin(a) * r)], 0.011, 6, 3));
    lines.push(new THREE.SphereGeometry(0.032, 5, 4).translate(Math.cos(a) * r, up * 0.62, Math.sin(a) * r));
  }
  for (let i = 0; i < 6; i++) { const a = i * 1.047; lines.push(tube([V(0, 0, 0), V(Math.cos(a) * 0.12, -0.6, Math.sin(a) * 0.12), V(Math.cos(a) * 0.2, -1.5, Math.sin(a) * 0.2)], 0.011, 8, 3)); }
  lines.push(new THREE.SphereGeometry(0.09, 10, 8));
  const base = mergeGeometries(lines), g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.attributes.position = base.attributes.position;
  g.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(places.flat()), 4));
  g.instanceCount = places.length;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec4 place; uniform float uTime; varying vec3 vP; varying float vR;
      void main() {
        float seed = place.x * 3.1 + place.z, beat = sin(uTime * 1.6 + seed);
        vec3 p = position;
        p.xz *= 1.0 + 0.18 * beat * step(0.0, p.y);
        vR = length(position);
        p = p * place.w + place.xyz;
        p += vec3(sin(uTime * 0.23 + seed) * 1.4, sin(uTime * 0.37 + seed * 2.0) * 0.6 + beat * 0.05, cos(uTime * 0.19 + seed) * 1.4);
        vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying vec3 vP; varying float vR;
      void main() { gl_FragColor = vec4(vec3(0.75, 0.92, 1.0) * (0.35 + 0.9 * smoothstep(0.25, 0.0, vR) + 0.5 * smoothstep(0.85, 1.0, vR)) * exp(-distance(cameraPosition, vP) * 0.03), 1.0); }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- Sparks and insects around the camera ----------
export function makeSparks(count) {
  const pos = new Float32Array(count * 3).map(() => random() * 50);
  const mesh = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.ShaderMaterial({
    uniforms: { ...shared, uScale: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uScale; varying vec3 vC;
      void main() {
        float s = fract(position.x * 5.31);
        vec3 p = position + vec3(sin(uTime * 0.31 + position.y), uTime * 0.10 + sin(uTime * 0.7 + position.x), cos(uTime * 0.27 + position.z)) * (0.5 + s);
        p.xz = cameraPosition.xz + mod(p.xz - cameraPosition.xz, 50.0) - 25.0;
        p.y = mod(p.y, 14.0) + 0.1;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        float blink = pow(0.5 + 0.5 * sin(uTime * (0.6 + s) + position.z * 5.0), 2.0);
        vC = (s < 0.55 ? vec3(0.25, 0.9, 1.0) : s < 0.85 ? vec3(0.45, 1.0, 0.55) : vec3(0.85, 0.5, 1.0)) * blink * smoothstep(25.0, 12.0, d) * smoothstep(0.5, 2.0, d);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(uScale * (0.018 + 0.03 * s * s) / max(d, 0.1), 1.5);
      }`,
    fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC * (smoothstep(0.5, 0.0, r) * 0.5 + smoothstep(0.18, 0.0, r) * 1.6), 1.0); }',
  }));
  mesh.frustumCulled = false;
  return mesh;
}

// ---------- Falling water ----------
// from: where it leaves the rock, out: direction (x, z) it leaps in, leap: how far, drop: how high, width: how wide
// wisp: a thin fall that drifts in the wind and turns to mist before it lands
// round: { x, z, r, angle, lip(angle), foot(angle) } for a wide fall that follows a curved cliff
function waterAt({ from, out, leap, drop, round }, across, far, t) {
  if (!round) return [from.x + out[0] * far - out[1] * across, from.y - drop * t * t, from.z + out[1] * far + out[0] * across];
  const a = round.angle + across / round.r, r = round.r - far, top = round.lip(a), foot = round.foot(a);
  return [round.x + Math.cos(a) * r, top - (top - foot) * t * t, round.z + Math.sin(a) * r];
}
export function makeFall(fall) {
  // soft: from here down (0..1) it dissolves into its own spray
  const { leap, drop, width, wisp = false } = fall, group = new THREE.Group(), layers = width > 4 ? 3 : 2, seed = random() * 50;
  for (let layer = 0; layer < layers; layer++) {
    const g = new THREE.PlaneGeometry(1, 1, Math.max(8, Math.round(width * 3)), 56), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const t = 1 - uv.getY(i), across = (uv.getX(i) - 0.5) * width * (wisp ? 0.7 + 1.3 * t : 0.92 + 0.2 * t);
      const far = leap * (1 - Math.exp(-t * 10)) + (layer - 0.6) * 0.45 * t + noise(across * 0.45, t * 1.8, layer * 3 + seed) * 0.8 * t;
      p.setXYZ(i, ...waterAt(fall, across, far, t));
    }
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uLayer: { value: layer }, uSeed: { value: seed }, uSoft: { value: fall.soft ?? 0.999 }, uSize: { value: new THREE.Vector2(width, drop) } }, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: `varying vec2 vUv; varying vec3 vP; uniform float uTime, uSeed; uniform vec2 uSize;
        void main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.0); float t = 1.0 - uv.y;
          ${wisp ? 'p.xz += vec2(sin(uTime * 0.5 + uSeed - t * 2.0) + 0.5, cos(uTime * 0.37 + uSeed - t * 1.6)) * t * t * uSize.x * 0.9;' : ''}
          vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vP; uniform float uLayer, uSeed, uSoft; uniform vec2 uSize;
        ${mistGLSL}
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }   // no sin(): it tears at large values
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        // Detail that is too small to see fades to its average instead of flickering.
        float seen(vec2 p) { return mix(noise(p), 0.5, smoothstep(0.35, 1.0, max(fwidth(p.x), fwidth(p.y)))); }
        float threads(vec2 p) { return mix(1.0 - abs(noise(p) * 2.0 - 1.0), 0.5, smoothstep(0.35, 1.0, max(fwidth(p.x), fwidth(p.y)))); }
        void main() {
          float t = 1.0 - vUv.y, x = vUv.x * uSize.x + uSeed, k = sqrt(uSize.y);
          // 't' runs evenly in time, so the water speeds up as it falls, as real water does.
          float run = t * k * 1.5 - uTime * 3.4 * (1.0 + uLayer * 0.12);
          float wide = (vUv.x - 0.5) * uSize.x;
          // The river splits into streams round stones at the lip; they fray and weave together lower down.
          float streams = noise(vec2(x * 0.42, 3.0 + t * 0.6)) * 0.65 + noise(vec2(x * 1.15, 9.0 + t * 1.2)) * 0.35;
          streams = smoothstep(0.30 - 0.08 * t, 0.56, streams + uLayer * 0.04);
          x += (noise(vec2(x * 0.8, run * 0.45)) - 0.5) * 0.9 * t + uLayer * 7.3;
          float rope = noise(vec2(x * 1.3, run * 0.40)), strand = threads(vec2(x * 3.4, run * 0.55)), thread = threads(vec2(x * 10.0, run * 0.9)), fine = seen(vec2(x * 27.0, run * 1.8));
          float body = rope * 0.34 + strand * 0.30 + thread * 0.22 + fine * 0.14;
          float clump = noise(vec2(x * 0.9 + 3.0, run * 1.1)) * 0.6 + noise(vec2(x * 2.3, run * 2.1)) * 0.4;      // heavier bursts of water
          float edge = uSize.x * 0.5 - abs(wide), ragged = smoothstep(0.0, ${wisp ? '0.35 * uSize.x' : '0.5 + 1.6 * t'}, edge - (strand - 0.3) * ${wisp ? '0.25 * uSize.x' : '1.1'} * (0.3 + t));
          float dense = smoothstep(0.36 + uLayer * 0.06, 0.72, body + (clump - 0.5) * 0.45);
          float lip = smoothstep(0.0, 0.10, t - 0.05 * noise(vec2(x * 1.4, 1.0)));
          float alpha = dense * ragged * lip * ${wisp ? 'smoothstep(1.0, 0.25, t + (clump - 0.5) * 0.7 * t) * 0.85' : 'mix(streams, 1.0, 0.25 * t)'} * (0.92 - uLayer * 0.22) * smoothstep(1.0, uSoft, t);
          float foam = smoothstep(0.50, 0.85, body * 0.8 + clump * (0.18 + 0.26 * t));
          vec3 c = mix(vec3(0.02, 0.12, 0.22), vec3(0.14, 0.44, 0.62), dense * 0.6 + thread * 0.35);
          c = mix(c, vec3(0.66, 0.90, 1.02), foam * (0.55 + 0.45 * t));
          c += vec3(0.02, 0.30, 0.38) * pow(1.0 - abs(streams * 2.0 - 1.0), 2.0) * 0.35;         // life in the water glows along the edges of the streams
          c += vec3(0.10, 0.34, 0.42) * smoothstep(0.80, 1.0, t) * dense * 0.7;
          gl_FragColor = vec4(throughMist(c, vP), alpha);
        }`,
    }));
    mesh.renderOrder = 61 + layer;
    group.add(mesh);
  }
  return group;
}

// Drops flying off the falling water, and clouds of spray where it lands.
//   falls: the same as for makeFall
export function makeSpray(falls) {
  const total = falls.reduce((sum, f) => sum + f.width, 0), group = new THREE.Group();
  const make = (count, vertex, fragment) => {
    const start = [], move = [], extra = [];
    for (const f of falls) for (let i = 0; i < count * f.width / total; i++) {
      const across = between(-0.5, 0.5) * f.width * 1.05, a = waterAt(f, across, 0, 0), b = waterAt(f, across, f.leap, 1);
      start.push(...a);
      move.push(b[0] - a[0], a[1] - b[1], b[2] - a[2]);
      extra.push(random(), random(), random(), Math.min(1.6, 0.5 + f.width * 0.09));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(start, 3));
    g.setAttribute('move', new THREE.Float32BufferAttribute(move, 3));
    g.setAttribute('extra', new THREE.Float32BufferAttribute(extra, 4));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uScale }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 move; attribute vec4 extra; uniform float uTime, uScale; varying float vG;
        void main() { vec3 p = position; float size = 1.0; vec3 wild = extra.xyz * 2.0 - 1.0; ${vertex}
          vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uScale * size / max(-mv.z, 0.5), 1.0, 700.0); }`,
      fragmentShader: `varying float vG; void main() { float r = length(gl_PointCoord - 0.5); ${fragment} }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 65;
    group.add(points);
  };
  const uScale = { value: 1 };
  make(2600, `
    float t = fract(extra.x + uTime * (0.24 + 0.06 * extra.y));
    p += vec3(move.x, 0.0, move.z) * (1.0 - exp(-t * 10.0)) * (1.0 + 0.35 * extra.y * t) + wild * vec3(1.0, 0.4, 1.0) * t * 1.6; p.y -= move.y * t * t;
    size = 0.03 + 0.05 * extra.z; vG = smoothstep(0.0, 0.1, t) * (0.25 + 0.5 * extra.y);`,
    'gl_FragColor = vec4(vec3(0.6, 0.9, 1.0) * vG * smoothstep(0.5, 0.1, r), 1.0);');
  make(300, `
    float age = fract(extra.x + uTime * (0.05 + 0.05 * extra.y));
    p += move * vec3(1.0, -1.0, 1.0) + vec3(wild.y, 0.0, wild.z) * (0.8 + age * 4.0) + vec3(move.x, 0.0, move.z) * age * 0.7;
    p.y += (0.1 + age * (2.0 + 5.0 * extra.z * extra.z)) * extra.w; size = (1.6 + age * 4.5) * extra.w; vG = sin(sqrt(age) * 3.1416) * 0.050;`,
    'float soft = smoothstep(0.5, 0.0, r); gl_FragColor = vec4(vec3(0.42, 0.75, 0.92) * vG * soft * soft, 1.0);');
  return { group, uScale };
}
