// Moments: linger at a landmark and the forest comes together for a while.
// First a hush (the wind drops, lights dim), then plants share one heartbeat, rings of light run out
// from the middle, creatures gather and a flock passes. It all dissolves when you walk on.
import * as THREE from 'three';
import { CLEARING_Z, END_Z, HOLLOW, OVERLOOK, POOL, POOLS, WALK_END, WALL, WATERFALL, WATER_LEVEL, withSeed } from './world.js';
import { shared } from './glow.js';
import * as life from './life.js';

const CLOSE = 5, LEFT = 12;            // how near a landmark a moment starts, and how far away it ends
const PATIENCE = 0.9;                  // seconds you have to linger
const PLANET = new THREE.Vector3(-0.40, 0.48, -1).normalize();

// kind: the shape the creatures gather in (see makeGuests). center: where the rings of light start (x, z).
// route: the flock's way: from, over, to.
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const pastPlanet = (x, z, distance, wide, low) => {
  const p = v(x, 1.75, z).addScaledVector(PLANET, distance), side = v(-PLANET.z, 0, PLANET.x).normalize();
  return [p.clone().addScaledVector(side, -wide).setY(p.y - low), p.clone().setY(p.y + low * 0.4), p.clone().addScaledVector(side, wide).setY(p.y + low * 0.5)];
};
const [wx, wz] = WATERFALL.dir;
const MOMENTS = [
  { kind: 0, z: POOL.z, center: [POOLS[0].x, POOLS[0].z], route: pastPlanet(POOL.x, POOL.z, 62, 60, 9) },
  { kind: 1, z: HOLLOW.z, center: [HOLLOW.x, HOLLOW.z], route: null },
  { kind: 2, z: WATERFALL.z, center: [POOLS[1].x, POOLS[1].z], route: [v(WALL.x + wx * 50 - wz * 30, 44, WALL.z + wz * 50 + wx * 30), v(WALL.x, 30, WALL.z), v(WATERFALL.x - wx * 30, 26, WATERFALL.z - wz * 30)] },
  { kind: 3, z: OVERLOOK.z, center: OVERLOOK.at(70), route: pastPlanet(OVERLOOK.x, OVERLOOK.z, 75, 75, 34) },
  { kind: 4, z: END_Z, end: WALK_END, center: [0, CLEARING_Z], route: [v(-75, 34, CLEARING_Z + 34), v(0, 19, CLEARING_Z + 14), v(75, 40, CLEARING_Z + 22)] },
];

const away = (m, z) => Math.max(z - m.z, (m.end ?? m.z) - z, 0);      // the great tree's moment lasts all the way in

export function makeMoments(scene) {
  const guests = withSeed(5, () => life.makeGuests(420)), flock = withSeed(6, () => life.makeFlock(17)), bow = life.makeMoonbow(15);
  bow.position.set(WALL.x - wx * 6, WATER_LEVEL, WALL.z - wz * 6);
  bow.rotation.y = Math.atan2(-wx, -wz);
  const extras = [guests, flock, bow];
  scene.add(...extras);

  let now = null, waited = 0, when = 0, linger = 0;
  const ease = THREE.MathUtils.smoothstep;
  return {
    hush: 0, power: 0, extras,
    update(z, seconds) {
      const here = MOMENTS.find(m => away(m, z) < CLOSE);
      if (!now) {
        waited = here ? waited + seconds : 0;
        if (waited > PATIENCE) {
          now = here; when = 0; linger = 1;
          shared.uKind.value = now.kind;
          now.route?.forEach((p, i) => shared.uRoute.value[i].copy(p));
        }
      }
      if (now) {
        when += seconds;
        const staying = away(now, z) < LEFT;
        linger = THREE.MathUtils.clamp(linger + seconds / (staying ? 2 : -3.5), 0, 1);
        if (!linger) { now = null; waited = 0; }
      }
      const held = ease(linger, 0, 1);
      this.hush = now ? held * ease(when, 0, 1.6) * (1 - ease(when, 2.6, 5)) : 0;
      this.power = now ? held * ease(when, 2.6, 7) : 0;
      shared.uHush.value = this.hush;
      shared.uMoment.value.set(now?.center[0] ?? 0, now?.center[1] ?? 0, this.power, when);
      guests.visible = this.power > 0;
      flock.visible = this.power > 0 && !!now.route;
      bow.visible = this.power > 0 && now.kind === 2;
    },
  };
}
