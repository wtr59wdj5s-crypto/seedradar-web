import createModule from "../engine/seed_engine.js";
import { splitSeed, toSigned64 } from "./seed.js";

// GitHub Pages is often very slow from mainland China. The same public build
// is also available from jsDelivr, so race the CDN against the local copy and
// use whichever arrives first. The local copy still wins inside the native
// app and when offline (it is precached by the service worker).
const ENGINE_WASM_URLS = [
  "https://cdn.jsdelivr.net/gh/wtr59wdj5s-crypto/seedradar-web@main/engine/seed_engine.wasm",
  new URL("../engine/seed_engine.wasm", import.meta.url).href,
];
let wasmBytesPromise = null;
const IS_NODE = Boolean(globalThis.process?.versions?.node) && globalThis.process?.type !== "renderer";

function isWasmBinary(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
}

function fetchWasmBytes(urls) {
  return new Promise((resolve, reject) => {
    let pending = urls.length;
    let settled = false;
    const controllers = urls.map(() => new AbortController());

    for (let index = 0; index < urls.length; index++) {
      fetch(urls[index], { signal: controllers[index].signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`${response.status} ${response.url}`);
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (!isWasmBinary(bytes)) throw new Error("Invalid WebAssembly response");
          if (settled) return;
          settled = true;
          controllers.forEach((controller, other) => {
            if (other !== index) controller.abort();
          });
          resolve(bytes);
        })
        .catch((error) => {
          pending--;
          if (!settled && pending === 0) reject(error);
        });
    }
  });
}

function getWasmBytes() {
  if (!wasmBytesPromise) {
    wasmBytesPromise = fetchWasmBytes(ENGINE_WASM_URLS).catch((error) => {
      // Let a later boot attempt retry after a transient network failure.
      wasmBytesPromise = null;
      throw error;
    });
  }
  return wasmBytesPromise;
}

async function createEngineModule() {
  // Node's Emscripten loader reads the local file through fs and cannot use
  // object URLs. The browser WebView/worker paths use the race below.
  if (IS_NODE) return createModule();

  const bytes = await getWasmBytes();
  const wasmUrl = URL.createObjectURL(new Blob([bytes], { type: "application/wasm" }));
  try {
    return await createModule({
      locateFile(path) {
        return path.endsWith(".wasm") ? wasmUrl : path;
      },
    });
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }
}

/**
 * Friendly display labels for a few engine version tags.
 * The value shown to users is the Minecraft release the tag models.
 */
const FRIENDLY_VERSION_LABELS = Object.freeze({
  "1.21 WD": "1.21.4",
  "1.20": "1.20–1.20.1",
});

function friendlyVersionLabel(engineLabel) {
  return FRIENDLY_VERSION_LABELS[engineLabel] || engineLabel;
}

/**
 * Thin browser-side facade over the Cubiomes WebAssembly engine.
 *
 * The engine is single-threaded. Browser finders use a separate Web Worker
 * with their own module instance, so the map and the finder never share a
 * native Generator handle.
 */
export class SeedEngine {
  constructor() {
    this.mod = null;
    this.versions = [];
    this.versionsNewestFirst = [];
    this.defaultVersion = null;
    this.versionsByValue = new Map();
    this.structures = {};
    this.palette = null;
    this.world = null;
    this._biomeNameCache = new Map();
  }

  async init() {
    this.mod = await createEngineModule();
    this._readVersionRegistry();
    this._readStructures();
    this._readPalette();
    return this;
  }

  _readVersionRegistry() {
    const mod = this.mod;
    const min = mod._wasm_version_min();
    const max = mod._wasm_version_max();
    const lowestSupported = 10; // Cubiomes MC_1_7; this app targets 1.7+.

    const versions = [];
    for (let value = min; value <= max; value++) {
      if (value < lowestSupported) continue;
      const length = mod._wasm_mc_name_length(value);
      if (length <= 0) continue;
      const engineLabel = mod.UTF8ToString(mod._wasm_mc_name_ptr(value), length);
      if (!engineLabel || engineLabel === "?") continue;
      versions.push({
        value,
        label: friendlyVersionLabel(engineLabel),
        engineLabel,
      });
    }

    this.versions = versions;
    this.versionsNewestFirst = [...versions].reverse();
    this.versionsByValue = new Map(versions.map((entry) => [entry.value, entry]));
    this.defaultVersion = this.versionsNewestFirst[0] || versions[versions.length - 1];
  }

  _readStructures() {
    const mod = this.mod;
    const count = mod._wasm_structure_type_count();
    const structures = {};
    for (let i = 0; i < count; i++) {
      const length = mod._wasm_structure_name_length(i);
      if (length <= 0) continue;
      const name = mod.UTF8ToString(mod._wasm_structure_name_ptr(i), length);
      if (name && name !== "?") structures[name] = i;
    }
    this.structures = structures;
  }

  _readPalette() {
    const mod = this.mod;
    const ptr = mod._malloc(768);
    if (!ptr) throw new Error("WASM malloc failed while reading biome colours");
    try {
      const rc = mod._wasm_biome_colors(ptr);
      if (rc !== 0) throw new Error(`Biome palette failed: ${rc}`);
      const source = new Uint8Array(mod.HEAPU8.buffer, ptr, 768);
      const rgba = new Uint8ClampedArray(256 * 4);
      for (let i = 0; i < 256; i++) {
        rgba[i * 4] = source[i * 3];
        rgba[i * 4 + 1] = source[i * 3 + 1];
        rgba[i * 4 + 2] = source[i * 3 + 2];
        rgba[i * 4 + 3] = 255;
      }
      this.palette = rgba;
    } finally {
      mod._free(ptr);
    }
  }

  getVersion(value) {
    return this.versionsByValue.get(Number(value)) || null;
  }

  /** True when the structure has a region-based config in this version. */
  isStructureAvailable(structureName, versionValue) {
    const type = this.structures[structureName];
    if (type === undefined) return false;
    return this.mod._wasm_structure_region_size(type, Number(versionValue)) > 0;
  }

  regionSize(structureName, versionValue) {
    const type = this.structures[structureName];
    if (type === undefined) return 0;
    return this.mod._wasm_structure_region_size(type, Number(versionValue));
  }

  /**
   * Point the native engine at a world. Old handles are always released so
   * long map sessions do not leak WASM memory.
   */
  initWorld(versionValue, seed) {
    const mod = this.mod;
    const version = Number(versionValue);
    const seedValue = toSigned64(seed);
    if (!this.versionsByValue.has(version)) {
      throw new Error(`Unsupported Minecraft version: ${versionValue}`);
    }

    if (this.world?.handle) mod._wasm_destroy(this.world.handle);

    const [low, high] = splitSeed(seedValue);
    const handle = mod._wasm_create(version, 0, low, high);
    if (!handle) throw new Error("Unable to create a native world generator");

    this.world = { version, seed: seedValue, handle };
    this._biomeNameCache.clear();
    return this.world;
  }

  destroy() {
    if (this.world?.handle) {
      this.mod._wasm_destroy(this.world.handle);
      this.world = null;
    }
  }

  /**
   * Generate a rectangular biome grid.
   * Coordinates are expressed in units of `scale` (4 for the 4-block biome
   * scale, 16 for the 16-block scale, and so on).
   */
  generateBiomes({ x, z, width, height, scale = 16, y = 15 }) {
    const mod = this.mod;
    if (!this.world) throw new Error("World generator is not initialised");
    if (width <= 0 || height <= 0) return new Int32Array(0);

    const count = width * height;
    const ptr = mod._malloc(count * 4);
    if (!ptr) throw new Error("WASM malloc failed while generating biomes");
    try {
      const rc = mod._wasm_ctx_generate_biomes(
        this.world.handle, x, z, width, height, scale, y, ptr,
      );
      if (rc !== 0) throw new Error(`Biome generation failed: ${rc}`);
      return Int32Array.from(new Int32Array(mod.HEAP32.buffer, ptr, count));
    } finally {
      mod._free(ptr);
    }
  }

  /** Biome id at an exact block coordinate, sampled at 4-block resolution. */
  biomeIdAtBlock(x, z) {
    if (!this.world) return -1;
    const sx = Math.floor(Number(x) / 4);
    const sz = Math.floor(Number(z) / 4);
    return this.mod._wasm_ctx_get_biome(this.world.handle, 4, sx, 15, sz);
  }

  biomeName(biomeId, versionValue = this.world?.version) {
    if (biomeId === undefined || biomeId === null || biomeId < 0) return "unknown";
    const key = `${versionValue}:${biomeId}`;
    const cached = this._biomeNameCache.get(key);
    if (cached) return cached;

    const mod = this.mod;
    const length = mod._wasm_biome_name_length(versionValue, biomeId);
    const name = length > 0
      ? mod.UTF8ToString(mod._wasm_biome_name_ptr(versionValue, biomeId), length)
      : "unknown";
    this._biomeNameCache.set(key, name);
    return name;
  }

  /** Fast estimated world spawn, in block coordinates. */
  estimateSpawn() {
    return this.#readSpawn(this.mod?._wasm_ctx_estimate_spawn);
  }

  /**
   * Accurate world spawn using the same search as the vanilla game. This is
   * slightly slower than the estimate but still only a few milliseconds per
   * seed, and avoids showing players a spawn that is off by tens of blocks.
   */
  getSpawn() {
    return this.#readSpawn(this.mod?._wasm_ctx_get_spawn) || this.estimateSpawn();
  }

  #readSpawn(readFunction) {
    if (!this.world || typeof readFunction !== "function") return null;
    const mod = this.mod;
    const ptr = mod._malloc(8);
    if (!ptr) return null;
    try {
      const ok = readFunction.call(mod, this.world.handle, ptr);
      if (!ok) return null;
      return {
        x: mod.getValue(ptr, "i32"),
        z: mod.getValue(ptr + 4, "i32"),
      };
    } finally {
      mod._free(ptr);
    }
  }

  /** Region-attempt position for a structure, or null if none is generated. */
  structurePosition(structureName, regionX, regionZ) {
    if (!this.world) return null;
    const type = this.structures[structureName];
    if (type === undefined) return null;
    const mod = this.mod;
    const [low, high] = splitSeed(this.world.seed);
    const ptr = mod._malloc(8);
    if (!ptr) return null;
    try {
      const ok = mod._wasm_structure_pos(
        type, this.world.version, low, high, regionX, regionZ, ptr,
      );
      if (!ok) return null;
      return {
        x: mod.getValue(ptr, "i32"),
        z: mod.getValue(ptr + 4, "i32"),
      };
    } finally {
      mod._free(ptr);
    }
  }

  /** Whether a structure can actually generate at this block position. */
  isStructureViable(structureName, x, z) {
    if (!this.world) return false;
    const type = this.structures[structureName];
    if (type === undefined) return false;
    return this.mod._wasm_ctx_structure_viable(this.world.handle, type, x, z) === 1;
  }
}
