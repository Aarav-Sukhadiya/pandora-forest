// Detail by distance, like in games: full models up close, simplified ones further out, flat pictures far away.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;

// A plain copy of a model with its placement applied, so every level of detail shares the same space.
export function solid(geometry, matrix) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geometry.attributes)) {
    if (!['position', 'normal', 'uv', 'color'].includes(name)) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.index = geometry.index;
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

// The same shape with fewer triangles; 'keep' is the share that stays.
export function simplify(geometry, keep) {
  const p = geometry.attributes.position;
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: p.count }, (_, i) => i);
  const target = Math.max(12, Math.floor(index.length * keep / 3) * 3), points = new Float32Array(p.array);
  let [out] = MeshoptSimplifier.simplify(index, points, 3, target, 1, ['Permissive', 'Prune']);     // without Permissive, scans full of texture seams collapse to nothing
  if (out.length > target * 1.7) [out] = MeshoptSimplifier.simplifySloppy(index, points, 3, target, null, 1);
  const g = new THREE.BufferGeometry();
  Object.assign(g.attributes, geometry.attributes);
  g.setIndex(new THREE.BufferAttribute(out, 1));
  return g;
}

// Pictures drawn at startup. They are lost if the browser resets the graphics card, so they can be drawn again.
const drawn = [];
export function drawOnce(draw) { drawn.push(draw); draw(); }
export const drawAgain = () => drawn.forEach(draw => draw());

// Photographs a model from two or three sides and puts the pictures on crossed cards.
export function makeCard(renderer, geometry, map, withTop = false) {
  const turns = [[0, 0, 0], [0, -Math.PI / 2, 0], ...(withTop ? [[Math.PI / 2, 0, 0]] : [])], px = 512, n = turns.length;
  const target = new THREE.WebGLRenderTarget(px * n, px, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  target.texture.anisotropy = 4;
  geometry.computeBoundingBox();
  const middle = geometry.boundingBox.getCenter(new THREE.Vector3()), size = geometry.boundingBox.getSize(new THREE.Vector3());
  const h = Math.max(size.x, size.y, size.z) / 2 * 1.02;
  // All sides stand next to each other and are drawn in one go.
  const stage = new THREE.Scene(), camera = new THREE.OrthographicCamera(-h, h * (2 * n - 1), h, -h, 0.01, h * 8);
  camera.position.z = h * 4;
  const look = new THREE.MeshBasicMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide });
  const pos = [], uv = [], normal = [], index = [], v = new THREE.Vector3();
  turns.forEach((turn, i) => {
    const mesh = new THREE.Mesh(geometry, look);
    mesh.rotation.set(...turn);
    mesh.position.copy(middle).negate().applyEuler(mesh.rotation).add(v.set(i * 2 * h, 0, 0));
    stage.add(mesh);
    const back = mesh.quaternion.clone().invert();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      v.set(a * h, b * h, 0).applyQuaternion(back);
      pos.push(v.x + middle.x, v.y + middle.y, v.z + middle.z);
      v.normalize();                                    // rounded shading, as if it had volume
      normal.push(v.x, v.y, v.z);
      uv.push((i + (a + 1) / 2) / n, (b + 1) / 2);
    }
    index.push(...[0, 1, 2, 0, 2, 3].map(k => k + i * 4));
  });
  drawOnce(() => {
    const oldColor = renderer.getClearColor(new THREE.Color()), oldAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.render(stage, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(oldColor, oldAlpha);
  });
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { geometry: g, map: target.texture };
}

// Many copies of one thing. Each copy is drawn with the level of detail that suits its distance,
// and copies out of view are left out.
//   levels: [{ geometry, material, until }], nearest first. 'until' is a distance, multiplied by
//           the size of the copy unless 'absolute' is set. The last level goes on until 'reach'.
export class Field {
  constructor(scene, levels, items, { shadows = true, reach = 110, absolute = false } = {}) {
    items = [...items].sort((a, b) => a.m.elements[14] - b.m.elements[14]);
    const n = items.length;
    this.n = n; this.reach = reach; this.levels = levels;
    this.m = new Float32Array(n * 16); this.glow = new Float32Array(n * 3).fill(1); this.size = new Float32Array(n); this.unit = new Float32Array(n);
    items.forEach((item, i) => {
      this.m.set(item.m.elements, i * 16);
      item.glow?.toArray(this.glow, i * 3);
      this.size[i] = item.m.getMaxScaleOnAxis();
      this.unit[i] = (absolute ? 1 : this.size[i]) * (0.88 + 0.24 * ((i * 0.618) % 1));     // no visible line where detail changes
    });
    this.meshes = levels.map(({ geometry, material }, k) => {
      const g = new THREE.BufferGeometry();
      g.index = geometry.index;
      Object.assign(g.attributes, geometry.attributes);
      g.setAttribute('glow', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const mesh = new THREE.InstancedMesh(g, material, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = k;                             // near things first, so they hide what is behind them
      mesh.castShadow = shadows && k < 2;
      mesh.receiveShadow = k < 2;
      scene.add(mesh);
      return mesh;
    });
  }
  // eye: camera position, dir: level view direction, wide: how far the view spreads sideways per unit ahead
  update(eye, dir, wide) {
    const { m, n, size, unit, reach, levels, meshes } = this, last = levels.length - 1, counts = levels.map(() => 0);
    let low = 0, high = n;
    while (low < high) { const mid = (low + high) >> 1; m[mid * 16 + 14] < eye.z - reach ? low = mid + 1 : high = mid; }
    for (let i = low; i < n && m[i * 16 + 14] < eye.z + 30; i++) {
      const o = i * 16, dx = m[o + 12] - eye.x, dy = m[o + 13] - eye.y, dz = m[o + 14] - eye.z;
      const along = dx * dir.x + dz * dir.z, room = 9 + size[i] * 1.5;
      if (along < -room || Math.abs(dx * dir.z - dz * dir.x) > Math.max(along, 0) * wide + room) continue;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > reach) continue;
      let k = 0;
      while (k < last && d > levels[k].until * unit[i]) k++;
      const c = counts[k]++, to = meshes[k].instanceMatrix.array, glow = meshes[k].geometry.attributes.glow.array;
      for (let j = 0; j < 16; j++) to[c * 16 + j] = m[o + j];
      for (let j = 0; j < 3; j++) glow[c * 3 + j] = this.glow[i * 3 + j];
    }
    meshes.forEach((mesh, k) => {
      mesh.count = counts[k];
      mesh.visible = counts[k] > 0;
      for (const [a, width] of [[mesh.instanceMatrix, 16], [mesh.geometry.attributes.glow, 3]]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, counts[k] * width);
        a.needsUpdate = counts[k] > 0;
      }
    });
  }
}
