import { SeedEngine } from "./engine-client.js";
import { parseSeedInput } from "./seed.js";

/**
 * Progressive high-resolution biome renderer.
 *
 * The visible map is first painted quickly at 16-block (or coarser) resolution
 * on the main thread. This worker then regenerates the same viewport at the
 * native 4-block biome scale and returns a ready-to-draw RGBA image. Keeping
 * the expensive 1.18+ generation here means panning and zooming never freeze.
 */

let enginePromise = null;

async function getEngine() {
  if (!enginePromise) enginePromise = new SeedEngine().init();
  return enginePromise;
}

self.onmessage = async (event) => {
  const request = event.data || {};
  if (request.type !== "render") return;

  try {
    const engine = await getEngine();
    const version = Number(request.version);
    const seed = parseSeedInput(request.seed);

    if (
      !engine.world ||
      engine.world.version !== version ||
      engine.world.seed !== seed
    ) {
      engine.initWorld(version, seed);
    }

    const width = Number(request.width);
    const height = Number(request.height);
    const biomes = engine.generateBiomes({
      x: Number(request.x),
      z: Number(request.z),
      width,
      height,
      scale: 4,
      y: 15,
    });

    const pixels = new Uint8ClampedArray(width * height * 4);
    const palette = engine.palette;
    for (let i = 0; i < biomes.length; i++) {
      let id = biomes[i];
      if (id < 0 || id > 255) id = 0;
      const source = id * 4;
      const target = i * 4;
      pixels[target] = palette[source];
      pixels[target + 1] = palette[source + 1];
      pixels[target + 2] = palette[source + 2];
      pixels[target + 3] = 255;
    }

    self.postMessage(
      {
        type: "detail",
        id: request.id,
        x: Number(request.x),
        z: Number(request.z),
        width,
        height,
        rgba: pixels.buffer,
      },
      [pixels.buffer],
    );
  } catch (error) {
    self.postMessage({
      type: "detailError",
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
