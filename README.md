# Pandora forest

A walk through a glowing night forest, in the browser. Made with three.js.

![The great tree](docs/great-tree.jpg)
![The waterfall](docs/waterfall.jpg)
![The forest path](docs/forest.jpg)

Run `./start.sh`, then scroll. It opens http://localhost:8081; Ctrl+C stops it. Needs internet, because three.js and meshoptimizer load from a CDN.

Add `?stats` to the address to see speed, resolution and triangle count.

The walk slows down at five places worth a look: a pool that mirrors the planet, a hollow of giant mushrooms, a waterfall in a ring of cliffs, a cliff over a glowing valley, and the great tree.

- `main.js`: settings at the top (how many trees, plants, rocks…), and where everything stands
- `flora.js`: shapes of the trees, glowing plants, great tree, waterfall and floating seeds
- `glow.js`: night mist, glow, water and the sky
- `lod.js`: draws far things with less detail, so near things can be sharp
- `rocks.js`: floating mountains and the waterfall's cliffs
- `life.js`: moths, spinning creatures, winged animals, petals, mist and moonlight
- `world.js`: ground height, the path and the places to stop (`STOPS`)

Models and textures in `assets/` are from Poly Haven (CC0, free for any use), shrunk for the web.
