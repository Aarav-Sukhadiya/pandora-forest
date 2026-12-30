// Shapes made in code: giant trees, glowing plants, vines, the great tree and seeds.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { between, noise, random } from './world.js';
import { mistGLSL, shared } from './glow.js';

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

// ---------- The great tree: a willow with thousands of glowing strands ----------
export function greatTree(scale) {
  const limbs = [], strands = [];
  const trunkCount = 11;
  for (let i = 0; i < trunkCount; i++) {              // a trunk woven from many stems
    const a = i / trunkCount * TAU, w = a + 1.5;
    limbs.push(tube([V(Math.cos(a) * 5.2, -0.8, Math.sin(a) * 5.2), V(Math.cos(a + 0.25) * 2.4, 1.2, Math.sin(a + 0.25) * 2.4), V(Math.cos(a + 0.8) * 1.25, 4.5, Math.sin(a + 0.8) * 1.25),
      V(Math.cos(w) * 1.1, 8.5, Math.sin(w) * 1.1), V(Math.cos(w + 0.2) * 2.4, 11.5, Math.sin(w + 0.2) * 2.4)], t => 0.75 - t * 0.35 + Math.sin(t * 20 + i) * 0.04, 80, 20));
  }
  for (let i = 0; i < 34; i++) {
    const a = i / 34 * TAU + between(-0.1, 0.1), reach = between(6, 13.5), top = between(12.5, 17.5) - reach * 0.12;
    const points = [V(Math.cos(a) * 1.3, 9.5, Math.sin(a) * 1.3), V(Math.cos(a) * reach * 0.35, top - 1, Math.sin(a) * reach * 0.35),
      V(Math.cos(a + 0.12) * reach * 0.7, top + 0.4, Math.sin(a + 0.12) * reach * 0.7), V(Math.cos(a + 0.2) * reach, top - 2, Math.sin(a + 0.2) * reach)];
    limbs.push(tube(points, t => 0.34 * (1 - t) + 0.05, 40, 12));
    const curve = new THREE.CatmullRomCurve3(points);
    for (let k = 0; k < 190; k++) {
      const at = curve.getPointAt(0.22 + 0.78 * random());
      strands.push([at.x + between(-0.9, 0.9), at.y, at.z + between(-0.9, 0.9), between(0.28, 0.86) * at.y].map(v => v * scale));
    }
  }
  const wood = mergeGeometries(limbs).scale(scale, scale, scale), uv = wood.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);   // keeps the bark its normal size
  return { wood, strands };
}
export function makeStrands(strands, colorTop, colorTip) {
  const steps = 22, width = 0.028, count = strands.length;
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
      varying float vT, vX, vChance; varying vec3 vP;
      void main() {
        float t = -position.y;
        vec3 p = (modelMatrix * vec4(root.xyz, 1.0)).xyz;
        p.y -= t * root.w;
        float bend = t * t * root.w * 0.055;
        p.x += sin(uTime * 0.6 + root.x * 0.5 + t * 2.5) * bend;
        p.z += cos(uTime * 0.5 + root.z * 0.5 + t * 2.0) * bend;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - p));
        float dist = distance(cameraPosition, p);
        p += side * position.x * max(${width}, dist * 0.0017);
        vT = t; vX = position.x * 2.0; vChance = chance; vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vT, vX, vChance; varying vec3 vP; uniform vec3 uTop, uTip;
      ${mistGLSL}
      void main() {
        float turn = vT * (48.0 + vChance * 30.0);
        float beads = mix(pow(0.5 + 0.5 * sin(turn), 4.0), 0.27, smoothstep(0.6, 2.0, fwidth(turn)));   // too small to see: no sparkle
        float travel = pow(0.5 + 0.5 * sin(vT * 7.0 - uTime * 1.3 + vChance * 6.28), 8.0);
        float g = (0.34 + beads * 0.22 + travel * 0.5) * (0.35 + 0.9 * vT) * max(1.0 - vX * vX, 0.0);
        vec3 c = mix(uTop, uTip, vT * 0.8 + vChance * 0.2) * g * (0.22 + vChance * 0.42);
        gl_FragColor = vec4(c * exp(-distance(cameraPosition, vP) * 0.008), 1.0);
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
// fade: true where the water turns to mist before it lands
export function makeFall(from, out, leap, drop, width, fade = false) {
  const group = new THREE.Group(), layers = width > 4 ? 3 : 2;
  for (let layer = 0; layer < layers; layer++) {
    const g = new THREE.PlaneGeometry(1, 1, Math.max(6, Math.round(width * 3)), 60), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const t = 1 - uv.getY(i), across = (uv.getX(i) - 0.5) * width * (0.86 + 0.34 * t) * (1 - layer * 0.10);
      const far = leap * (1 - Math.exp(-t * 12)) + (layer - 1) * 0.55 * t + noise(across * 0.55, t * 2.2, layer * 3 + from.x) * 1.1 * t;
      p.setXYZ(i, from.x + out[0] * far - out[1] * across, from.y - drop * t * t, from.z + out[1] * far + out[0] * across);
    }
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uLayer: { value: layer }, uSize: { value: new THREE.Vector2(width, drop) } }, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vP; uniform float uLayer; uniform vec2 uSize;
        ${mistGLSL}
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }   // no sin(): it tears at large values
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float t = 1.0 - vUv.y, x = vUv.x * uSize.x, speed = 1.0 + uLayer * 0.13;
          // 't' runs evenly in time, so the water speeds up as it falls, as real water does.
          float run = t * sqrt(uSize.y) * 1.9 - uTime * 3.6 * speed;
          x += (noise(vec2(x * 0.7, run * 0.6)) - 0.5) * 0.7 * t + uLayer * 7.3;
          float rope = noise(vec2(x * 1.5, run * 0.35)), strand = noise(vec2(x * 5.0, run * 0.8)), thread = noise(vec2(x * 15.0, run * 1.3)), fine = noise(vec2(x * 38.0, run * 2.4));
          float body = rope * 0.42 + strand * 0.28 + thread * 0.20 + fine * 0.10;
          float clump = noise(vec2(x * 1.1 + 3.0, run * 1.5));                                 // pulses of heavier water
          float edge = min(vUv.x, 1.0 - vUv.x) * uSize.x, ragged = smoothstep(0.0, 0.35 + 1.1 * t, edge - (strand - 0.35) * 0.9 * (0.3 + t));
          float dense = smoothstep(0.34 + 0.06 * t + uLayer * 0.07, 0.70, body + (clump - 0.5) * 0.42);
          float alpha = dense * ragged * smoothstep(0.0, 0.05, t) * ${fade ? 'smoothstep(1.0, 0.45, t)' : '1.0'} * (0.88 - uLayer * 0.20);
          float foam = smoothstep(0.52, 0.86, body * 0.85 + 0.30 * clump * (0.4 + 0.6 * t));
          vec3 c = mix(vec3(0.015, 0.09, 0.19), vec3(0.12, 0.36, 0.55), dense * 0.55 + thread * 0.45);
          c = mix(c, vec3(0.55, 0.80, 0.95), foam * (0.45 + 0.5 * t) * (0.6 + 0.6 * fine));
          c += vec3(0.05, 0.42, 0.50) * smoothstep(0.75, 1.0, t) * dense * 0.5;                // the pool glows up into it
          gl_FragColor = vec4(throughMist(c, vP), alpha);
        }`,
    }));
    mesh.renderOrder = 61 + layer;
    group.add(mesh);
  }
  return group;
}

// Drops flying off the falling water, and clouds of spray where it lands.
//   falls: [{ from, out, leap, drop, width }]
export function makeSpray(falls) {
  const total = falls.reduce((sum, f) => sum + f.width, 0), group = new THREE.Group();
  const make = (count, vertex, fragment) => {
    const start = [], move = [], extra = [];
    for (const f of falls) for (let i = 0; i < count * f.width / total; i++) {
      const across = between(-0.5, 0.5) * f.width * 1.1;
      start.push(f.from.x - f.out[1] * across, f.from.y, f.from.z + f.out[0] * across);
      move.push(f.out[0] * f.leap, f.drop, f.out[1] * f.leap);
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
  make(1500, `
    float t = fract(extra.x + uTime * (0.24 + 0.06 * extra.y));
    p += vec3(move.x, 0.0, move.z) * (1.0 - exp(-t * 12.0)) * (1.0 + 0.35 * extra.y * t) + wild * vec3(1.0, 0.4, 1.0) * t * 1.6; p.y -= move.y * t * t;
    size = 0.03 + 0.05 * extra.z; vG = smoothstep(0.0, 0.1, t) * (0.25 + 0.5 * extra.y);`,
    'gl_FragColor = vec4(vec3(0.6, 0.9, 1.0) * vG * smoothstep(0.5, 0.1, r), 1.0);');
  make(150, `
    float age = fract(extra.x + uTime * (0.05 + 0.05 * extra.y));
    p += move * vec3(1.0, -1.0, 1.0) + vec3(wild.y, 0.0, wild.z) * (0.8 + age * 4.0) + vec3(move.x, 0.0, move.z) * age * 0.7;
    p.y += (0.3 + age * (3.0 + 5.0 * extra.z)) * extra.w; size = (1.6 + age * 4.5) * extra.w; vG = sin(sqrt(age) * 3.1416) * 0.040;`,
    'float soft = smoothstep(0.5, 0.0, r); gl_FragColor = vec4(vec3(0.42, 0.75, 0.92) * vG * soft * soft, 1.0);');
  return { group, uScale };
}
