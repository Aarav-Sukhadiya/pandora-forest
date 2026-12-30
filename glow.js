// The night look: mist, moonlight and the way plants glow.
import * as THREE from 'three';

export const shared = {
  uTime: { value: 0 },
  uMoon: { value: new THREE.Vector3(-0.35, 0.62, -0.7).normalize() },
  uWalker: { value: new THREE.Vector3(0, -99, 0) },      // where you stand
  uHand: { value: new THREE.Vector3(0, -99, 0) },        // where the pointer touches the ground
  // A landmark's moment (see moments.js):
  uMoment: { value: new THREE.Vector4() },               // its middle (x, z), strength 0..1, seconds since it began
  uHush: { value: 0 },                                   // the stillness just before
  uKind: { value: 0 },                                   // which landmark
  uRoute: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },     // the flock's way
};

// Rings of light running out from the middle of a moment.
export const momentGLSL = /* glsl */`
  uniform vec4 uMoment; uniform float uHush;
  float momentRing(vec2 at) {
    if (uMoment.z <= 0.0 || uMoment.w < 3.0) return 0.0;
    float age = mod(uMoment.w - 3.0, 7.5), off = (distance(at, uMoment.xy) - age * 12.0) / (1.6 + age * 0.7);
    return exp(-off * off) * uMoment.z * smoothstep(7.5, 4.0, age);
  }
`;

export const mistGLSL = /* glsl */`
  uniform float uTime; uniform vec3 uMoon;
  vec3 mistColor(vec3 dir) {
    float toMoon = max(dot(dir, uMoon), 0.0);
    return mix(vec3(0.010, 0.040, 0.062), vec3(0.012, 0.030, 0.075), clamp(dir.y * 2.0, 0.0, 1.0))
      + vec3(0.035, 0.085, 0.15) * pow(toMoon, 4.0);
  }
  // Mist lies thick on the ground and thins out upwards.
  vec3 throughMist(vec3 color, vec3 p) {
    vec3 ray = p - cameraPosition;
    float dist = length(ray);
    float top = max(max(cameraPosition.y, p.y), 0.0), low = max(min(cameraPosition.y, p.y), 0.0);   // the valley is full of mist
    float height = max(top - low, 0.01);
    float thick = (exp(-low * 0.09) - exp(-top * 0.09)) / (0.09 * height);
    float mist = 1.0 - exp(-dist * (0.0009 + 0.017 * clamp(thick, 0.0, 1.0) * mix(1.0, 0.55, smoothstep(0.0, -15.0, p.y))));
    return mix(color, mistColor(ray / max(dist, 0.001)), mist);
  }
`;

// Adds mist and (optionally) bioluminescence to a normal three.js material.
//   veins: GLSL giving a glow amount from 'albedo', 'vWorldP' and 'vLocal'
//   sway:  how much the plant moves in the wind, and bends away from you
//   curl:  the plant folds up when you come near
//   reach: distance at which copies shrink away to nothing
export function night(material, { veins, sway = 0, curl = false, reach = 0, extra } = {}) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = `varying vec3 vWorldP, vLocal, vGlow; varying float vTouch; uniform float uTime; uniform vec3 uWalker, uHand; ${momentGLSL}
      #ifdef USE_INSTANCING
        attribute vec3 glow;
      #endif
      ` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLocal = position;
        vGlow = vec3(1.0);
        #ifdef USE_INSTANCING
          vGlow = glow;
        #endif`)
      .replace('#include <project_vertex>', `
        #ifdef USE_INSTANCING
          vec3 origin = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        #else
          vec3 origin = modelMatrix[3].xyz;
        #endif
        vTouch = 0.0;
        ${reach ? `transformed *= 1.0 - smoothstep(${(reach * 0.8).toFixed(1)}, ${reach.toFixed(1)}, distance(origin, cameraPosition));` : ''}
        ${sway ? `vec2 fromYou = origin.xz - uWalker.xz;
          float close = smoothstep(4.5, 1.2, length(fromYou)), hand = smoothstep(2.6, 0.4, distance(origin.xz, uHand.xz));
          vTouch = max(close * 0.55, hand);` : ''}
        ${curl ? `float fold = smoothstep(0.12, 0.75, vTouch);
          transformed *= vec3(1.0 - 0.62 * fold, 1.0 - 0.72 * fold, 1.0 - 0.62 * fold);` : ''}
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition = modelMatrix * mvPosition;
        ${sway ? `float lift = abs(mvPosition.y - origin.y);
          // Gusts roll through the forest, so you can watch the wind arrive.
          float gust = pow(0.5 + 0.5 * sin(dot(origin.xz, vec2(0.075, 0.05)) - uTime * 0.85 + sin(origin.z * 0.03) * 2.0), 2.0) * (1.0 - 0.85 * uHush) + 0.7 * momentRing(origin.xz);
          float sway = lift * ${sway.toFixed(3)};
          mvPosition.xz += vec2(0.9, 0.35) * sway * gust * 2.2;
          mvPosition.xz += vec2(sin(uTime * 1.3 + origin.x * 1.7 + lift), cos(uTime * 1.1 + origin.z * 1.7 + lift)) * sway * (0.5 + gust);
          mvPosition.xyz += sin(vec3(5.1, 6.3, 5.7) * uTime + mvPosition.zxy * vec3(4.0, 5.0, 4.5)) * min(sway, 0.12) * 0.22 * (0.3 + gust);
          mvPosition.xz += normalize(fromYou + 0.001) * close * min(lift, 1.5) * 0.22;` : ''}
        vWorldP = mvPosition.xyz;
        mvPosition = viewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = 'varying vec3 vWorldP, vLocal, vGlow; varying float vTouch;\n' + mistGLSL + momentGLSL + `
      float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float noise3(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      ` + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${veins ? `{ vec3 albedo = diffuseColor.rgb; float pulse = 0.72 + 0.28 * sin(uTime * 0.8 + vWorldP.x * 0.35 + vWorldP.z * 0.3) + 0.9 * pow(0.5 + 0.5 * sin(dot(vWorldP.xz, vec2(0.03, 0.09)) + uTime * 0.9), 14.0);   // breathing, and waves of light running through the forest
          float away = distance(vWorldP.xz, uMoment.xy);
          pulse = mix(pulse, 0.85 + 0.40 * sin(uMoment.w * 1.5 - away * 0.10), uMoment.z * smoothstep(110.0, 60.0, away)) * (1.0 - 0.6 * uHush) + 1.7 * momentRing(vWorldP.xz) * smoothstep(1.0, 9.0, distance(vWorldP, cameraPosition));     // one heartbeat
          pulse *= 1.0 + vTouch * 1.5; vec3 light = vec3(0.0); ${veins}
          totalEmissiveRadiance += light * pulse; }` : ''}`)
      .replace('#include <fog_fragment>', `
        // One broken pixel would be spread over the whole picture by the bloom effect.
        if (any(isnan(gl_FragColor.rgb)) || any(isinf(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);
        gl_FragColor.rgb = throughMist(min(gl_FragColor.rgb, vec3(20.0)), vWorldP);`);
    extra?.(shader);
  };
  material.userData.extra = extra;
  material.customProgramCacheKey = () => `night${sway}/${curl}/${reach}/${veins ?? ''}/${extra ?? ''}`;
  return material;
}

// ---------- Sky: stars, a gas giant with bands and a storm, and two moons ----------
// Also used by the water, which mirrors it.
const skyGLSL = /* glsl */`
      ${mistGLSL} ${momentGLSL}
      float hash(vec3 p) { p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.07 + 3.1; a *= 0.5; } return s; }
      // Returns coverage; n is the surface normal of the ball.
      float ball(vec3 d, vec3 c, float size, out vec3 n) {
        c = normalize(c);
        float b = dot(d, c), disc = b * b - 1.0 + size * size;
        n = vec3(0.0);
        if (b < 0.0 || disc < 0.0) return 0.0;
        n = (d * (b - sqrt(disc)) - c) / size;
        return smoothstep(0.0, 0.012 * size, disc);
      }
      vec3 skyColor(vec3 d) {
        vec3 c = mix(vec3(0.010, 0.026, 0.055), vec3(0.003, 0.007, 0.022), clamp(d.y * 1.3, 0.0, 1.0));
        float milky = smoothstep(0.42, 0.0, abs(dot(d, normalize(vec3(0.7, 0.35, 0.55)))));
        c += milky * (vec3(0.05, 0.045, 0.10) * pow(fbm(d * 5.0), 2.0) + vec3(0.02, 0.05, 0.07) * pow(fbm(d * 9.0 + 4.0), 3.0) * 2.0);
        vec3 cell = floor(d * 170.0), at = fract(d * 170.0) - 0.5;
        float h = hash(cell);
        float star = step(0.9925 - milky * 0.006, h) * smoothstep(0.32, 0.0, length(at));
        c += star * mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.85, 0.7), fract(h * 91.0)) * (0.4 + 2.5 * pow(fract(h * 571.0), 6.0));

        if (uMoment.z > 0.0) for (int i = 0; i < 3; i++) {      // shooting stars, which the water mirrors too
          float t = uMoment.w * 0.23 + float(i) * 0.37, turn = floor(t), k = fract(t) * 4.0;
          if (k > 1.0) continue;
          vec3 go = normalize(vec3(0.75, -0.42, 0.1)), head = normalize(vec3(-1.0 + 1.5 * hash(vec3(turn, float(i), 1.0)), 0.75 + 0.35 * hash(vec3(turn, float(i), 2.0)), -1.0)) + go * k * 0.55;
          vec3 off = d - normalize(head); float along = dot(off, go), across = length(off - go * along);
          c += vec3(0.7, 0.9, 1.0) * smoothstep(0.0035, 0.0, across) * smoothstep(-0.22, 0.0, along) * step(along, 0.0) * sin(k * 3.1416) * 2.2 * uMoment.z;
        }
        vec3 sun = normalize(vec3(-0.55, 0.45, 0.75)), n;
        float a = ball(d, vec3(-0.40, 0.48, -1.0), 0.29, n);
        if (a > 0.0) {
          vec3 q = n; q.xy = mat2(0.94, -0.34, 0.34, 0.94) * q.xy;
          float swirl = fbm(vec3(q.x * 2.0 + uTime * 0.004, q.y * 9.0, q.z * 2.0)) - 0.5;
          float band = sin(q.y * 17.0 + swirl * 5.0) * 0.5 + 0.5;
          float fine = fbm(vec3(q.x * 3.0, q.y * 34.0 + swirl * 6.0, q.z * 3.0));
          vec3 g = mix(vec3(0.07, 0.20, 0.52), vec3(0.42, 0.66, 0.95), band * 0.6 + fine * 0.5);
          g = mix(g, vec3(0.75, 0.88, 1.0), smoothstep(0.62, 0.9, fine) * 0.6);
          vec2 s = (q.xy - vec2(0.28, -0.22)) * vec2(1.0, 2.1);
          float eye = length(s + swirl * 0.06);
          g = mix(g, mix(vec3(0.05, 0.10, 0.32), vec3(0.6, 0.8, 1.0), 0.5 + 0.5 * sin(eye * 60.0 + atan(s.y, s.x) * 2.0)), smoothstep(0.22, 0.14, eye) * 0.65);
          float lit = smoothstep(-0.45, 0.8, dot(n, sun));
          float edge = pow(1.0 - max(dot(n, -d), 0.0), 3.0);
          g = g * (0.03 + 1.0 * lit) + vec3(0.010, 0.026, 0.060) + vec3(0.12, 0.34, 0.75) * edge * lit * 1.1;
          c = mix(c, g * 0.75, a);
        }
        vec3 pc = normalize(vec3(-0.40, 0.48, -1.0));       // light spilling round the planet
        c += vec3(0.03, 0.08, 0.18) * exp(-max(acos(clamp(dot(d, pc), -1.0, 1.0)) - 0.29, 0.0) * 7.0) * (1.0 - a);
        for (int i = 0; i < 2; i++) {
          vec3 where = i == 0 ? vec3(0.34, 0.60, -1.0) : vec3(0.10, 0.86, -1.0);
          float m = ball(d, where, i == 0 ? 0.055 : 0.026, n);
          if (m > 0.0) {
            float crater = 0.55 + 0.6 * fbm(n * 4.0 + float(i) * 7.0);
            vec3 tint = i == 0 ? vec3(0.95, 0.86, 0.80) : vec3(0.80, 0.90, 0.95);
            c = mix(c, tint * crater * (0.02 + smoothstep(-0.1, 0.8, dot(n, sun))) * 0.9, m);
          }
        }
        float mist = exp(-max(d.y, 0.0) * 7.0);
        c = mix(c, mistColor(d), mist);
        // Forested ridges all round the horizon, paler the further away, so the world has no visible end.
        if (d.y < 0.34) {
          vec3 round = vec3(normalize(d.xz + 1e-5), 0.0);
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            vec3 at = vec3(round.xy * (2.6 + k * 1.7), k * 7.0);
            float top = 0.150 - k * 0.045 + (0.15 - k * 0.035) * (noise(at) - 0.35) + 0.03 * noise(at * 4.0);
            top += (0.007 + 0.004 * k) * noise(vec3(round.xy * 60.0, k)) + 0.004 * noise(vec3(round.xy * 150.0, k + 5.0)) + 0.002 * noise(vec3(round.xy * 420.0, k + 9.0));     // treetops
            vec3 woods = mix(mistColor(d) * 0.80, vec3(0.006, 0.030, 0.036), 0.22 + 0.17 * k);
            woods = mix(mistColor(d), woods, smoothstep(-0.01, max(top, 0.02), d.y));       // each stands in mist
            c = mix(c, woods, smoothstep(0.003, -0.003, d.y - top));
          }
        }
        return c;
      }`;
export function makeSky() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 40), new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD;
      ${skyGLSL}
      void main() { gl_FragColor = vec4(skyColor(normalize(vD)), 1.0); }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 50;                                // after the solid things, so hidden sky costs nothing
  return mesh;
}

// ---------- Water: mirrors the sky, with threads of light below the surface ----------
// foam: { x, z, reach, wall, dir } where falling water lands, and the cliff it comes down
export function makeWater(radius, choppy, foam = { x: 0, z: 0, reach: 0 }) {
  return new THREE.Mesh(new THREE.CircleGeometry(radius, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, uChoppy: { value: choppy }, uFoam: { value: new THREE.Vector3(foam.x, foam.z, foam.reach) },
      uWall: { value: new THREE.Vector3(foam.wall?.x, foam.wall?.z, foam.wall?.r) }, uDir: { value: new THREE.Vector2(...(foam.dir ?? [1, 0])) } },
    vertexShader: 'varying vec3 vP; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: /* glsl */`
      varying vec3 vP; uniform float uChoppy; uniform vec3 uFoam, uHand, uWall; uniform vec2 uDir;
      ${skyGLSL}
      float ripple(vec2 p, vec2 from, float reach) { float d = distance(p, from); return sin(d * 4.5 - uTime * 6.0) * 0.12 * smoothstep(reach, 0.0, d); }
      float waves(vec2 p) { return noise(vec3(p * 1.3, uTime * 0.35)) + 0.4 * noise(vec3(p * 3.7 + 9.0, uTime * 0.6))
        + ripple(p, uHand.xz, 2.2) * 1.2 + (uFoam.z > 0.0 ? ripple(p, uFoam.xy, uFoam.z) * 1.5 : 0.0); }
      void main() {
        vec3 view = normalize(vP - cameraPosition);
        float e = 0.05, h = waves(vP.xz), choppy = uChoppy * (1.0 - 0.75 * uHush);
        vec3 n = normalize(vec3((h - waves(vP.xz + vec2(e, 0.0))) / e * choppy, 1.0, (h - waves(vP.xz + vec2(0.0, e))) / e * choppy));
        vec3 r = reflect(view, n);
        r.y = abs(r.y);
        float mirror = 0.7 + 0.3 * pow(1.0 - max(dot(-view, n), 0.0), 3.0);
        float thread = smoothstep(0.05, 0.0, abs(noise(vec3(vP.xz * 0.9 + n.xz * 2.0, uTime * 0.08)) - 0.5));
        vec3 c = skyColor(normalize(r)) * mirror + vec3(0.002, 0.016, 0.022) + vec3(0.02, 0.30, 0.36) * thread * (0.12 + 0.5 * uMoment.z) + vec3(0.06, 0.34, 0.42) * momentRing(vP.xz) * (0.4 + 0.6 * h);
        if (uFoam.z > 0.0) {
          // Follow the mirrored ray to the cliff and see whether it meets the falls there.
          vec3 calm = reflect(view, normalize(mix(vec3(0.0, 1.0, 0.0), n, 0.4))); calm.y = abs(calm.y);
          vec2 o = vP.xz - uWall.xy, w = normalize(calm.xz); float b = dot(o, w), s = -b + sqrt(max(b * b - dot(o, o) + (uWall.z + 3.0) * (uWall.z + 3.0), 0.0));
          vec2 hit = normalize(o + w * s); float high = s * calm.y / max(length(calm.xz), 0.01), angle = abs(atan(hit.x * uDir.y - hit.y * uDir.x, dot(hit, uDir)));
          float half1 = mix(mix(0.50, 0.37, smoothstep(6.0, 9.0, high)), 0.24, smoothstep(17.0, 21.0, high));
          float shine = smoothstep(half1 + 0.08, half1 - 0.22, angle) * smoothstep(31.0, 26.0, high);
          c = mix(c, vec3(0.012, 0.035, 0.050), smoothstep(1.75, 1.4, angle) * smoothstep(32.0, 26.0, high) * 0.8);       // dark rock
          c += vec3(0.12, 0.30, 0.38) * shine * (0.25 + 1.0 * noise(vec3(angle * 34.0, high * 0.25 + uTime * 1.6, 1.0))) * (0.55 + 0.9 * clamp(h, 0.0, 1.0)) * mirror;
          float d = distance(vP.xz, uFoam.xy), churn = fbm(vec3(vP.xz * 1.1 - normalize(vP.xz - uFoam.xy) * uTime * 0.7, uTime * 0.25));
          float froth = smoothstep(0.62, 0.95, churn + 0.62 * smoothstep(uFoam.z, 0.0, d));
          c += mix(vec3(0.05, 0.28, 0.36), vec3(0.40, 0.68, 0.80), froth) * froth * 0.55 + vec3(0.01, 0.10, 0.14) * smoothstep(uFoam.z * 1.4, 0.0, d);
        }
        gl_FragColor = vec4(throughMist(c, vP), 1.0);
      }`,
  }));
}
