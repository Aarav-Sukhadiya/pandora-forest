// Everything that flies, drifts and falls.
import * as THREE from 'three';
import { between, pathGLSL, random } from './world.js';
import { mistGLSL, shared } from './glow.js';

// Many copies of one small shape, moved entirely by the graphics card.
//   a, b: four numbers each per copy, free for the shader to use
function swarm(shape, copies, vertex, fragment, options = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = shape.index;
  Object.assign(g.attributes, shape.attributes);
  for (const name of ['a', 'b']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(copies.flatMap(c => c[name])), 4));
  g.instanceCount = copies.length;
  const glows = options.solid ? {} : { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.DoubleSide, ...glows,
    vertexShader: `attribute vec4 a, b; uniform float uTime, uKind; uniform vec4 uMoment; uniform vec3 uRoute[3]; varying vec2 vUv; varying vec3 vP, vC; varying float vF;
      vec3 hue(float h) { return h < 0.4 ? vec3(0.15, 0.85, 1.0) : h < 0.6 ? vec3(0.35, 1.0, 0.6) : h < 0.8 ? vec3(0.7, 0.4, 1.0) : vec3(1.0, 0.4, 0.75); }
      ${pathGLSL}
      vec3 turned(vec3 p, float yaw) { float c = cos(yaw), s = sin(yaw); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
      void main() { vUv = uv; vC = hue(b.w); vF = 1.0; vec3 p = position; ${vertex} vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vP, vC; varying float vF; ${mistGLSL}
      void main() { vec3 c = vec3(0.0); ${fragment} gl_FragColor = vec4(${options.solid ? 'throughMist(c, vP)' : 'c * vF * exp(-distance(cameraPosition, vP) * 0.012)'}, 1.0); }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = options.solid ? 5 : 60;
  return mesh;
}

// Glowing moths that flutter about their own spot. home: [x, y, z]
export function makeMoths(homes) {
  return swarm(new THREE.PlaneGeometry(2, 1.5, 2, 1).rotateX(-Math.PI / 2), homes.map(h => ({ a: [...h, random() * 100], b: [between(0.07, 0.16), between(0.8, 2.2), between(7, 12), random()] })), `
    float t = uTime * 0.35 + a.w;
    vec3 way = vec3(sin(t * 1.3) + 0.6 * sin(t * 2.9 + 1.0), 0.45 * sin(t * 2.1) + 0.12 * sin(uTime * b.z * 0.5), cos(t * 1.1) + 0.6 * cos(t * 2.3)) * b.y;
    vec2 go = vec2(1.3 * cos(t * 1.3) + 1.74 * cos(t * 2.9 + 1.0), -1.1 * sin(t * 1.1) - 1.38 * sin(t * 2.3));
    float flap = 0.25 + 0.95 * sin(uTime * b.z + a.w);
    p = vec3(p.x * cos(flap), abs(p.x) * sin(flap), p.z) * b.x;
    float called = uMoment.z * smoothstep(30.0, 10.0, distance(a.xz, uMoment.xy)), ring = a.w + uTime * 0.25;      // a landmark's moment draws them in
    vec3 home = mix(a.xyz, vec3(uMoment.x + cos(ring) * (4.0 + b.y * 2.0), 1.0 + b.y * 1.2, uMoment.y + sin(ring) * (4.0 + b.y * 2.0)), called);
    p = turned(p, atan(-go.x, -go.y)) + home + way; vF = smoothstep(0.8, 2.5, distance(p, cameraPosition));`, `
    vec2 q = vec2(abs(vUv.x - 0.5) * 2.0, vUv.y);
    float upper = length((q - vec2(0.45, 0.66)) * vec2(1.0, 1.5)), lower = length((q - vec2(0.36, 0.27)) * vec2(1.3, 1.6)), d = min(upper, lower);
    if (d > 0.45) discard;
    c = vC * (0.25 + 1.1 * smoothstep(0.30, 0.45, d) + 0.7 * pow(0.5 + 0.5 * sin(atan(q.y - 0.5, q.x) * 16.0), 6.0)) + 0.5 * smoothstep(0.12, 0.0, q.x);`);
}

// Little creatures that open like a parasol and spiral up out of the plants.
export function makeSpinners(homes) {
  return swarm(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), homes.map(h => ({ a: [...h, random()], b: [between(0.13, 0.30), between(0.6, 1.8), between(0.035, 0.07), random()] })), `
    float age = fract(uTime * b.z + a.w), open = smoothstep(0.0, 0.12, age) * smoothstep(1.0, 0.85, age), turn = age * 16.0 + a.w * 40.0;
    p = turned(p * vec3(open, 1.0, open), uTime * 5.0 + a.w * 9.0);
    p.y += dot(position.xz, position.xz) * 0.28 * (1.0 + 0.4 * sin(uTime * 6.0 + a.w * 30.0));
    p = p * b.x + a.xyz + vec3(cos(turn) * b.y * age, age * 6.5, sin(turn) * b.y * age);
    vF = open * smoothstep(2.0, 5.0, distance(p, cameraPosition));`, `
    vec2 q = vUv * 2.0 - 1.0; float r = length(q), rib = pow(0.5 + 0.5 * cos(atan(q.y, q.x) * 14.0), 5.0);
    c = vC * (0.18 + 0.9 * rib * r + 1.2 * smoothstep(0.82, 0.97, r)) + vec3(1.0) * smoothstep(0.2, 0.0, r);`);
}

// Great winged animals circling. circles: { x, y, z, r, size, speed }
export function makeFlyers(circles) {
  const wings = new THREE.PlaneGeometry(2, 1, 24, 6).rotateX(-Math.PI / 2);
  return swarm(wings, circles.map(c => ({ a: [c.x, c.y, c.z, c.r], b: [c.size, c.speed, random() * 100, random()] })), `
    float s = abs(p.x), t = uTime + b.z, beat = 0.35 + 0.65 * smoothstep(-0.2, 0.6, sin(t * 0.45));     // flap for a while, then glide
    float chord = s < 0.10 ? mix(1.5, 0.75, s / 0.10) : 0.95 * pow(1.0 - s, 0.6) + 0.04;
    p.z = p.z * chord + s * 0.42 - 0.30 * smoothstep(0.0, 0.45, s) * (1.0 - s);
    p.y = pow(s, 1.4) * (0.10 + 0.5 * beat * sin(t * 3.4 - s * 1.6)) - 0.05 * beat * sin(t * 3.4);
    float turn = t * b.y, bank = -0.45 * sign(b.y);
    p.xy = mat2(cos(bank), sin(bank), -sin(bank), cos(bank)) * p.xy;
    p = turned(p * b.x, -turn + (b.y > 0.0 ? 3.1416 : 0.0));
    p += a.xyz + vec3(cos(turn) * a.w, sin(turn * 2.3 + b.z) * 3.0, sin(turn) * a.w * 0.8);`, `
    float s = abs(vUv.x - 0.5) * 2.0, edge = smoothstep(0.75, 1.0, abs(vUv.y - 0.5) * 2.0);
    float bone = pow(0.5 + 0.5 * cos(s * 34.0 + vUv.y * 5.0), 14.0), spots = smoothstep(0.35, 0.1, length(fract(vec2(s * 11.0, vUv.y * 4.0)) - 0.5));
    c = mix(vec3(0.02, 0.07, 0.11), vec3(0.05, 0.17, 0.20), s) * (0.7 + 0.5 * vUv.y) + vC * (0.05 * bone + 0.10 * edge + 0.28 * spots * step(0.62, fract(floor(s * 11.0) * 0.37 + floor(vUv.y * 4.0) * 0.61)));`, { solid: true });
}

// Leaves and petals drifting down around you.
export function makePetals(count) {
  return swarm(new THREE.PlaneGeometry(1, 0.55), Array.from({ length: count }, () => ({ a: [random() * 40, random() * 13, random() * 40, random() * 100], b: [between(0.03, 0.075), between(0.25, 0.6), between(0.8, 2.4), random()] })), `
    float t = uTime * b.z + a.w, cx = cos(t), sx = sin(t);
    p = vec3(p.x, p.y * cx, p.y * sx) * b.x; p = turned(p, t * 0.7);
    vec3 at = vec3(a.x + uTime * 0.35 + sin(t * 0.6) * 0.7, a.y - uTime * b.y, a.z + cos(t * 0.5) * 0.7);
    at.xz = cameraPosition.xz + mod(at.xz - cameraPosition.xz, 40.0) - 20.0; at.y = mod(at.y, 13.0);
    p += at;`, `
    vec2 q = vUv * 2.0 - 1.0; if (abs(q.y) > 1.0 - q.x * q.x) discard;
    c = mix(vec3(0.05, 0.16, 0.13), vC * 0.45, 0.45) * (0.6 + 0.6 * smoothstep(0.15, 0.0, abs(q.y)));`, { solid: true });
}

// Low banks of mist sliding between the trees.
export function makeMistBanks(count) {
  return swarm(new THREE.PlaneGeometry(1, 1), Array.from({ length: count }, () => ({ a: [random() * 90, between(0.2, 2.2), random() * 90, random() * 100], b: [between(12, 24), between(2.5, 5), between(0.25, 0.7), 0] })), `
    vec3 at = vec3(a.x + uTime * b.z, a.y, a.z + sin(uTime * 0.07 + a.w) * 4.0);
    at.xz = cameraPosition.xz + mod(at.xz - cameraPosition.xz, 90.0) - 45.0;
    float d = distance(at.xz, cameraPosition.xz);
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - at));
    p = at + side * p.x * b.x + vec3(0.0, p.y * b.y, 0.0);
    vF = smoothstep(7.0, 16.0, d) * smoothstep(45.0, 32.0, d); vC = vec3(a.w, uTime, 0.0);`, `
    vec2 q = vUv * 2.0 - 1.0;
    float body = 0.55 + 0.25 * sin(vUv.x * 9.0 + vC.x + vC.y * 0.25) + 0.2 * sin(vUv.x * 17.0 - vC.y * 0.4 + vUv.y * 6.0);
    float soft = max(1.0 - dot(q, q), 0.0);
    c = vec3(0.015, 0.042, 0.058) * body * soft * soft;`);
}

// Shafts of moonlight between the trees. places: [x, z]
export function makeShafts(places) {
  return swarm(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), places.map(([x, z]) => ({ a: [x, -0.5, z, random() * 100], b: [between(1.2, 3.2), between(20, 30), 0, 0] })), `
    vec3 at = a.xyz, side = normalize(cross(uMoonDir, cameraPosition - at));
    p = at + side * p.x * b.x * (1.0 + p.y * 0.4) + uMoonDir * p.y * b.y;
    float d = distance(at.xz, cameraPosition.xz);
    vF = smoothstep(5.0, 14.0, d) * smoothstep(75.0, 45.0, d) * (0.65 + 0.35 * sin(uTime * 0.31 + a.w) * sin(uTime * 0.17 + a.w * 2.0));`.replaceAll('uMoonDir', 'vec3(-0.349, 0.619, -0.699)'), `
    float s = 1.0 - abs(vUv.x - 0.5) * 2.0;
    c = vec3(0.020, 0.044, 0.072) * s * s * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.35, vUv.y);`);
}

// ---------- Only during a landmark's moment (see moments.js) ----------
// Glowing moths that stream in from all sides and gather in a shape:
//   0 a whirl over the pool, 1 a twisting tunnel along the path, 2 spirals climbing the waterfall, 3 lanterns out of the valley, 4 a wheel round the great tree
export function makeGuests(count) {
  return swarm(new THREE.PlaneGeometry(2, 1.5, 2, 1).rotateX(-Math.PI / 2), Array.from({ length: count }, () => ({ a: [random(), random(), random(), random() * 100], b: [between(0.07, 0.15), between(-1, 1), between(6, 10), random()] })), `
    float when = uMoment.w, T = when * 0.32, r, angle, big = 1.0; vec3 at;
    vec2 mid = uMoment.xy;
    if (uKind < 0.5) {
      angle = a.x * 6.283 + T * (1.6 - a.y); r = 1.0 + 6.5 * pow(a.y, 0.7); at = vec3(mid.x + cos(angle + a.y * 3.0) * r, 0.2 + 5.5 * pow(1.0 - a.y, 2.5), mid.y + sin(angle + a.y * 3.0) * r);
    } else if (uKind < 1.5) {
      float z = -168.0 - fract(a.x + when * 0.018) * 52.0; angle = z * 0.22 + T * 1.5 + floor(a.y * 3.0) * 2.094; at = vec3(pathAt(z) + cos(angle) * (2.6 + 0.5 * a.z), 3.1 + sin(angle) * 2.2, z);
      big = smoothstep(-220.0, -212.0, z) * smoothstep(-168.0, -173.0, z);
    } else if (uKind < 2.5) {
      float up = fract(a.x + when * 0.028); angle = up * 9.0 + floor(a.y * 4.0) * 1.571 + T; r = 9.0 - 4.0 * up + a.z; at = vec3(mid.x + cos(angle) * r, up * 25.0, mid.y + sin(angle) * r);
      big = 2.4 * smoothstep(0.0, 0.08, up) * smoothstep(1.0, 0.8, up);
    } else if (uKind < 3.5) {
      float up = fract(a.x + when * 0.016); at = vec3(mid.x + (a.y - 0.5) * 95.0, -14.0 + up * 52.0, mid.y + (a.z - 0.5) * 70.0) + vec3(sin(T + a.w), 0.0, cos(T * 0.8 + a.w)) * 4.0;
      big = 8.0 * smoothstep(0.0, 0.2, up) * smoothstep(1.0, 0.7, up);
    } else {
      float arm = floor(a.y * 3.0) * 2.094; r = 24.0 + 26.0 * a.x; angle = arm + a.x * 4.2 - T * 0.7; at = vec3(mid.x + cos(angle) * r, 7.0 + 24.0 * a.x + b.y * 1.5 + sin(angle * 2.0 + T) * 2.0, mid.y + sin(angle) * r); big = 4.0;
    }
    float here = smoothstep(3.0 + 3.0 * a.z, 8.0 + 4.0 * a.z, when) * uMoment.z;
    at += vec3(sin(a.w * 7.0), 0.25 + 0.5 * a.y, cos(a.w * 5.0)) * (1.0 - here) * 22.0 * max(1.0, big * 0.4);
    at += vec3(sin(uTime * 1.3 + a.w), sin(uTime * 1.9 + a.w * 2.0), cos(uTime * 1.1 + a.w)) * 0.22 * min(big, 4.0);
    float flap = 0.25 + 0.95 * sin(uTime * b.z + a.w);
    p = vec3(p.x * cos(flap), abs(p.x) * sin(flap) + p.z * 0.5, p.z) * b.x * big * smoothstep(0.0, 0.3, here);
    p = turned(p, a.w + T) + at; vF = smoothstep(1.2, 3.5, distance(p, cameraPosition));`, `
    vec2 q = vec2(abs(vUv.x - 0.5) * 2.0, vUv.y);
    float d = min(length((q - vec2(0.45, 0.66)) * vec2(1.0, 1.5)), length((q - vec2(0.36, 0.27)) * vec2(1.3, 1.6)));
    if (d > 0.45) discard;
    c = vC * (0.45 + 1.2 * smoothstep(0.28, 0.45, d)) + 0.6 * smoothstep(0.14, 0.0, q.x);`);
}

// A flock of the great winged animals in a wedge, gliding along uRoute.
export function makeFlock(count) {
  const wings = new THREE.PlaneGeometry(2, 1, 24, 6).rotateX(-Math.PI / 2);
  return swarm(wings, Array.from({ length: count }, (_, i) => ({ a: [Math.ceil(i / 2), i % 2 ? 1 : -1, between(-1, 1), random() * 6.28], b: [between(2.6, 3.8) * (i ? 1 : 1.5), 0, 0, random()] })), `
    float s = abs(p.x), k = mod(uMoment.w - 4.0, 34.0) / 17.0 - a.x * 0.022;
    vec3 way = mix(mix(uRoute[0], uRoute[1], k), mix(uRoute[1], uRoute[2], k), k), go = normalize(mix(uRoute[1] - uRoute[0], uRoute[2] - uRoute[1], k));
    float beat = 0.4 + 0.6 * smoothstep(-0.3, 0.5, sin(uTime * 0.5 + a.w)), phase = uTime * 3.2 - a.x * 0.5;
    float chord = s < 0.10 ? mix(1.5, 0.75, s / 0.10) : 0.95 * pow(1.0 - s, 0.6) + 0.04;
    p.z = p.z * chord + s * 0.42 - 0.30 * smoothstep(0.0, 0.45, s) * (1.0 - s);
    p.y = pow(s, 1.4) * (0.10 + 0.5 * beat * sin(phase - s * 1.6)) - 0.05 * beat * sin(phase);
    p *= b.x * uMoment.z * step(0.0, uMoment.w - 4.0) * smoothstep(0.0, 0.12, k) * smoothstep(1.0, 0.88, k);
    p = turned(p, atan(-go.x, -go.z)) + way + vec3(-go.z, 0.0, go.x) * a.y * a.x * 3.6 + vec3(0.0, a.z + sin(uTime * 0.6 + a.w) * 0.6, 0.0);`, `
    float s = abs(vUv.x - 0.5) * 2.0, edge = smoothstep(0.75, 1.0, abs(vUv.y - 0.5) * 2.0);
    float spots = smoothstep(0.35, 0.1, length(fract(vec2(s * 11.0, vUv.y * 4.0)) - 0.5));
    c = mix(vec3(0.02, 0.07, 0.11), vec3(0.05, 0.17, 0.20), s) + vC * (0.22 * edge + 0.55 * spots + 0.10 * pow(0.5 + 0.5 * cos(s * 34.0 + vUv.y * 5.0), 14.0));`, { solid: true });
}

// A rainbow made by moonlight in the waterfall's spray.
export function makeMoonbow(radius) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.4, radius * 1.2).translate(0, radius * 0.6, 0), new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vQ; void main() { vQ = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vQ; uniform vec4 uMoment; uniform float uTime;
      void main() {
        float r = length(vQ) / ${radius.toFixed(1)}, k = (r - 0.78) / 0.22;                 // 0 = violet inside, 1 = red outside
        vec3 c = max(1.0 - abs(k * vec3(4.0) - vec3(3.0, 2.0, 1.0)) * vec3(0.75, 0.8, 0.75), 0.0) + vec3(0.35, 0.0, 0.0) * smoothstep(0.35, 0.05, abs(k - 0.08));
        float band = smoothstep(0.0, 0.45, k) * smoothstep(1.0, 0.55, k), sweep = smoothstep(0.0, 0.25, uMoment.z * 1.3 - abs(atan(vQ.x, vQ.y)) / 1.571 * 1.0);
        float inside = 0.05 * smoothstep(0.2, 0.80, r) * smoothstep(0.90, 0.80, r);
        gl_FragColor = vec4((mix(vec3(dot(c, vec3(0.33))) * vec3(0.75, 0.95, 1.15), c, 0.42) * band * 0.20 + inside * vec3(0.3, 0.6, 0.8)) * uMoment.z * sweep * smoothstep(0.0, 4.0, vQ.y) * (0.85 + 0.15 * sin(uTime * 0.9 + vQ.x * 0.4)), 1.0);
      }`,
  }));
  mesh.renderOrder = 66;
  return mesh;
}
