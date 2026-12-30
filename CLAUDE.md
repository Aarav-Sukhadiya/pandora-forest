# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A scroll-driven three.js scene: scrolling walks the camera along a path through a glowing night forest to a great tree in a clearing. It is plain ES modules with no build step, package manager, linter or tests.

## Running

```sh
./start.sh          # serves on http://localhost:8081 and opens the browser
./start.sh 9000     # other port
```

It must be served over HTTP (`file://` blocks the models) and needs internet: three.js and meshoptimizer come from a CDN through the import map in `index.html`. Change the three.js version there, in both entries. Checking a change means loading the page and scrolling through it; shader errors only show in the browser console. `?stats` shows fps, resolution, triangles and draw calls.

## Architecture

- `world.js`: seeded `random`/`between`/`pick`/`noise`, `pathX(z)`, `groundHeight(x, z)`, the viewpoints (`STOPS`), pools and cliff. Everything is placed using these.
- `glow.js`: `night(material, …)`, the shared uniforms, the mist GLSL, the sky and the water that mirrors it.
- `flora.js`: procedural geometry (trunks, glowing plants, great tree) and the custom-shader strands, waterfall, seeds and sparks.
- `lod.js`: `Field` (instances with level of detail), `simplify`, `makeCard`.
- `rocks.js`: floating mountains, the waterfall cliff (`SIDE_FALLS` are the thin streams; the great fall steps down over `ledgeHeight()`, and `main.js` builds its three sheets from the same function, so change them together) and the rock material.
- `life.js`: GPU-animated swarms (moths, spinners, flyers, petals, mist, moonlight shafts). All motion is in the vertex shader.
- `loading.js`: the loading screen (a plain script, so it can report modules that fail to load). `download()` in `main.js` feeds it real download progress and `building()` marks the stages after that. Assets must go through `download()` to be counted.
- `moments.js`: what happens when you linger at a landmark: a hush, then one shared heartbeat, rings of light, gathering creatures and a passing flock. It drives `uMoment`, `uHush`, `uKind` and `uRoute` in `glow.js`; the creatures' shapes are in `life.js` (`makeGuests`, `makeFlock`, `makeMoonbow`). `?calm` turns it off, and reduced motion skips it.
- `main.js`: count and exposure settings at the top, then asset loading, placement of everything section by section, post-processing, and the scroll/animation loop.

The walk runs toward **negative z**, from `START_Z` past `END_Z`, where the great tree is first seen whole, to `WALK_END` close to its roots; the tree is at `CLEARING_Z`. On that last stretch (`under` in `main.js`) the lens widens, the eye sinks and the gaze tilts up. The page's scroll length is the `3400vh` body height in `index.html`.

### Viewpoints

- `STOPS` in `world.js` lists where the walk slows and what the camera turns towards. `zAt()` in `main.js` maps scroll to position through a cost table, so near a stop the same scroll covers less ground (`SLOWDOWN`). It never blocks scrolling.
- `blocksView()` keeps giant trees out of the sight lines, `foreground()` keeps plants from standing right in front of a stop, and `inWater()`/`cliff()` keep things out of the pools and off the valley edge. New placement code should respect them.
- The camera height is the constant `EYE`. It deliberately has no head bob and doesn't follow the ground, so keep the path itself at height 0.

### Materials: `night()`

Every lit material goes through `night()`, which patches a standard three.js material with `onBeforeCompile` to add height-based mist (instead of three.js fog), sway and glow.

- `veins` is a GLSL snippet that sets `light` (added as emissive) and may change `diffuseColor`. It can read `albedo`, `vWorldP`, `vLocal`, `vGlow`, `uTime`, `hash3` and `noise3`.
- It changes the material in place and returns it. Clone first if the same material needs two looks.
- Options: `sway` (wind, and leaning away from the walker), `curl` (folds up when approached), `reach` (shrinks away by that distance; match it to the `Field`'s `reach`), `extra` (more shader patching).
- An instanced mesh using a `night()` material needs a per-instance `glow` attribute. `Field` adds it; a hand-built `InstancedMesh` must add its own, as the floating mountains' trees do.
- `uWalker` and `uHand` hold the camera's and the pointer's place on the ground; plants, ground and water react to them.
- The program cache key includes the source text of `veins` and `extra`, not values that `extra` closes over.

### Placement

- Items are `{ m: Matrix4, glow?: Color }`. `instanced()` (shapes made in code) and `scatter()` (loaded models, spread over `kit[name]`) turn them into `Field`s.
- A `Field` has one `InstancedMesh` per level of detail and refills them as the camera moves (`refreshFields()`, a few fields per frame). Level distances are multiplied by the instance's size unless `absolute`. Models go full → simplified → card, a picture on crossed planes.
- Large single objects go in `far`, which hides them beyond `FAR_VIEW`.
- The valley under the overlook is `valleyForest()`: only domes of leaf clusters, kept low towards `LAKE` so the water stays in view, with a few giant mushrooms. The lake sits where it mirrors the planet from the overlook.
- The edge of the map is hidden by `outerWoods()` (domes of leaves far from the path) and by the ridges drawn into `skyColor()`, which the water mirrors too. Both have to leave the planet clear.
- The canopy dominates the triangle count (about 90 leaf clusters per tree), so be careful with its `near`/`middle` distances.
- In flora geometry, the vertex `color` attribute is glow strength, not colour. The hue comes from the instance's `glow`.
- Plants don't use real lights. They push to `lights`, which the Ground section bakes into the ground's vertex colours, so anything that adds to `lights` must run before that section.
- The floating mountains reuse the pachira leaf material that the Giant trees section cloned and passed through `night()`, so that section must run first.

### Things that must stay in sync

- `pathX` and its GLSL twin `pathGLSL`, next to each other in `world.js`.
- The planet's direction `(-0.40, 0.48, -1.0)` appears twice in the sky shader in `glow.js` and once in the environment light in `main.js`. `POOL` in `world.js` looks the same way, so that the water mirrors the planet.

### Gotchas

- The great tree has its own seed (`TREE_SEED`, through `withSeed()`), so other changes don't reshape it.
- The layout comes from one seeded random sequence. Adding, removing or reordering any `random()`, `between()` or `pick()` call, or changing a count, moves everything placed after it.
- `night()` clamps colours and zeroes NaN/Inf pixels because bloom would spread one bad pixel over the whole picture. The raw `ShaderMaterial`s don't have this protection.
- `keepSmooth()` lowers the resolution when frames are slow and raises it again later, so a blurry picture can be a performance symptom.
- Anything rendered once at startup (cards, environment light) must go through `drawOnce()`. A lost WebGL context wipes render targets, and three.js doesn't restore their content. Headless Chromium with Vulkan loses the context once during loading.
- The shadow map is only redrawn when the view has moved on (`shadowMap.autoUpdate` is off).
- `prefers-reduced-motion` freezes time and turns off scroll smoothing and mouse look. New motion should respect it by using `shared.uTime` or the `still` flag.

## Assets

Models and textures in `assets/` are from Poly Haven (CC0), shrunk for the web: 2K source files, colour kept at 2K, plant normal maps at 1K and roughness at 512, converted with `gltf-transform optimize` (Meshopt + WebP). Poly Haven ships leaf cut-outs as a separate alpha map, which has to be merged into the colour texture first. Textures are named `<name>-color.webp` and `<name>-normal.webp`, which `surface(name)` expects. Models load by the names in `MODEL_NAMES`; `kit[name]` holds their separate meshes.
